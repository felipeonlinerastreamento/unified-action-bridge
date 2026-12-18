/**
 * Cliente da API de gerenciamento da 1NCE (SIM Management v2). Server-only.
 * Credenciais: variáveis NCE_CLIENT_ID e NCE_CLIENT_SECRET (do usuário de API criado no portal da 1NCE);
 * sem elas, o que o admin salvou em Configurações › Integrações (integracoes_segredos, só o servidor lê).
 * Token: POST /oauth/token com Basic id:segredo; vale ~1 h e é renovado sozinho (401 renova uma vez).
 * 429/503 respeitam Retry-After. Chamadas que mudam algo na 1NCE são bloqueadas no Modo teste.
 */
const BASE = "https://api.1nce.com/management-api";

type Config = { clientId: string | null; clientSecret: string | null; origem: "ambiente" | "tela" | null };
let cacheCfg: { em: number; cfg: Config } | null = null;
let cacheToken: { valor: string; ate: number; dono: string } | null = null;

export function limparCache1nce() { cacheCfg = null; cacheToken = null; }

const limpar = (v: string | null | undefined) => (v ?? "").replace(/^[\s"']+|[\s"']+$/g, "") || null;

export async function config1nce(): Promise<Config> {
  if (cacheCfg && Date.now() - cacheCfg.em < 60_000) return cacheCfg.cfg;
  let salvos: Record<string, string> = {};
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).from("integracoes_segredos").select("chave, valor").like("chave", "NCE_%");
    salvos = Object.fromEntries((data || []).map((r: any) => [r.chave, r.valor]));
  } catch { /* sem a tabela: só ambiente */ }
  const envId = limpar(process.env.NCE_CLIENT_ID);
  const envSeg = limpar(process.env.NCE_CLIENT_SECRET);
  const cfg: Config = envId && envSeg
    ? { clientId: envId, clientSecret: envSeg, origem: "ambiente" }
    : { clientId: limpar(salvos.NCE_CLIENT_ID), clientSecret: limpar(salvos.NCE_CLIENT_SECRET), origem: salvos.NCE_CLIENT_ID ? "tela" : null };
  cacheCfg = { em: Date.now(), cfg };
  return cfg;
}

export const nceConfigurado = async () => { const c = await config1nce(); return !!(c.clientId && c.clientSecret); };

export class Erro1nce extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem); }
}

async function lerCorpo(res: Response): Promise<any> {
  const t = await res.text();
  if (!t) return null;
  try { return JSON.parse(t); } catch { return t; }
}

function mensagemErro(status: number, corpo: any): string {
  const m = typeof corpo === "string" ? corpo : corpo?.message ?? corpo?.error_token ?? corpo?.errorCode ?? "";
  const base = status === 401 || status === 400 && /credential|auth/i.test(String(m)) ? "Credenciais da 1NCE recusadas"
    : status === 403 ? "A 1NCE recusou (chip de outra conta ou usuário de API sem permissão)"
    : status === 404 ? "Chip não encontrado na 1NCE"
    : status === 409 ? "A 1NCE recusou por conflito (ação já em andamento?)"
    : status === 422 ? "Chip vencido na 1NCE: só a renovação é permitida pela API"
    : status === 429 ? "Limite de chamadas da 1NCE atingido; tente em alguns minutos"
    : `Erro da 1NCE (${status})`;
  return m ? `${base}: ${String(m).slice(0, 300)}` : base;
}

async function token(forcar = false): Promise<string> {
  const cfg = await config1nce();
  if (!cfg.clientId || !cfg.clientSecret) throw new Error("Integração 1NCE não configurada (Configurações › Integrações).");
  if (!forcar && cacheToken && cacheToken.dono === cfg.clientId && cacheToken.ate > Date.now()) return cacheToken.valor;
  const res = await fetch(`${BASE}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${cfg.clientId}:${cfg.clientSecret}`)}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ grant_type: "client_credentials" }),
  });
  const corpo = await lerCorpo(res);
  if (!res.ok || !corpo?.access_token) throw new Erro1nce(res.status || 401, mensagemErro(res.status === 200 ? 401 : res.status, corpo));
  const segundos = Number(corpo.expires_in) || 3600;
  cacheToken = { valor: String(corpo.access_token), ate: Date.now() + Math.max(60, segundos - 120) * 1000, dono: cfg.clientId };
  return cacheToken.valor;
}

/** Só confere as credenciais (para a tela de Integrações). */
export async function testarCredenciais1nce(): Promise<void> { await token(true); }

type Resposta = { dados: any; cabecalhos: Headers };

export async function nceFetch(caminho: string, opcoes: { metodo?: string; corpo?: unknown; resumo?: string } = {}): Promise<Resposta> {
  const metodo = (opcoes.metodo ?? "GET").toUpperCase();
  if (metodo !== "GET") {
    const { modoTesteAtivo, registrarPrevia, resumoCorpo, ModoTesteBloqueado } = await import("@/lib/modo-teste.server");
    if (modoTesteAtivo()) {
      await registrarPrevia({ canal: "1nce", destino: caminho, resumo: opcoes.resumo ?? `${metodo} ${caminho}`, conteudo: resumoCorpo(opcoes.corpo ?? null), bloqueado: true });
      throw new ModoTesteBloqueado(opcoes.resumo ?? "a ação na 1NCE");
    }
  }
  let renovou = false;
  for (let tentativa = 1; tentativa <= 4; tentativa++) {
    const res = await fetch(`${BASE}${caminho}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${await token()}`,
        Accept: "application/json",
        ...(opcoes.corpo !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    if (res.status === 401 && !renovou) { renovou = true; await token(true); continue; }
    if ((res.status === 429 || res.status === 503) && tentativa < 4) {
      const espera = Math.min(30, Number(res.headers.get("retry-after")) || 2 ** tentativa);
      await new Promise((r) => setTimeout(r, espera * 1000));
      continue;
    }
    const dados = await lerCorpo(res);
    if (!res.ok) throw new Erro1nce(res.status, mensagemErro(res.status, dados));
    return { dados, cabecalhos: res.headers };
  }
  throw new Erro1nce(429, mensagemErro(429, null));
}

const enc = encodeURIComponent;

/** Uma página de SIMs (até 100) e o total de páginas informado no cabeçalho. */
export async function listarSims1nce(pagina: number, tamanho = 100) {
  const { dados, cabecalhos } = await nceFetch(`/v2/sims?page=${pagina}&pageSize=${tamanho}`);
  return {
    sims: Array.isArray(dados) ? dados : [],
    totalPaginas: Number(cabecalhos.get("x-total-pages")) || null,
    total: Number(cabecalhos.get("x-total-count")) || null,
  };
}

export const sim1nce = async (iccid: string) => (await nceFetch(`/v2/sims/${enc(iccid)}`)).dados;
export const conexao1nce = async (iccid: string) => (await nceFetch(`/v2/sims/${enc(iccid)}/status`)).dados;
export const cotaDados1nce = async (iccid: string) => (await nceFetch(`/v2/sims/${enc(iccid)}/quota/data`)).dados;
export const cotaSms1nce = async (iccid: string) => (await nceFetch(`/v2/sims/${enc(iccid)}/quota/sms`)).dados;
export const uso1nce = async (iccid: string, de: string, ate: string) =>
  (await nceFetch(`/v2/sims/${enc(iccid)}/usage?start_dt=${de}&end_dt=${ate}`)).dados;
export const eventos1nce = async (iccid: string, tamanho = 15) => {
  const d = (await nceFetch(`/v2/sims/${enc(iccid)}/events?page=1&pageSize=${tamanho}`)).dados;
  return Array.isArray(d) ? d : d?.events ?? [];
};

export const resetar1nce = (iccid: string) =>
  nceFetch(`/v2/sims/${enc(iccid)}/reset`, { metodo: "POST", resumo: `Resetar a conexão do chip ${iccid}` });
export const alterarStatus1nce = (iccid: string, status: "Enabled" | "Disabled") =>
  nceFetch(`/v2/sims/${enc(iccid)}`, { metodo: "PUT", corpo: { iccid, status }, resumo: `${status === "Enabled" ? "Ativar" : "Desativar"} o chip ${iccid}` });
export const recarga1nce = (iccid: string, formaPagamento: string) =>
  nceFetch(`/v2/sims/${enc(iccid)}/topup?payment_method=${enc(formaPagamento)}`, { metodo: "POST", resumo: `Recarga (top up) do chip ${iccid}` });
