/**
 * Cliente da API GSIM da Kore/Saitro (https://kore.saitro.com/api). Server-only.
 * A Saitro só responde para IPs liberados: o Gestão sai pelo IP fixo 209.71.67.84 (egress do app no Fly).
 * Credenciais: KORE_USUARIO e KORE_SENHA no ambiente; sem elas, o que o admin salvou em Configurações ›
 * Integrações (integracoes_segredos, só o servidor lê).
 * Token: GET /token/?username&password devolve o token e o cabeçalho Authorization. Cada usuário tem um token
 * só, com limite de requisições, então ele fica guardado (memória + integracoes_segredos KORE_TOKEN) e é
 * reaproveitado; ao vencer (401/403/429) faz /token/clear/ e pede outro, uma vez por chamada.
 * Chamadas que mudam algo (bloquear/desbloquear) são bloqueadas no Modo teste.
 */
const BASE = "https://kore.saitro.com/api";
export const IP_SAIDA_GESTAO = "209.71.67.84";

type Config = { usuario: string | null; senha: string | null; origem: "ambiente" | "tela" | null };
type Token = { token: string; authorization: string; dono: string; usos: number };
let cacheCfg: { em: number; cfg: Config } | null = null;
let cacheToken: Token | null = null;

export function limparCacheKore() { cacheCfg = null; cacheToken = null; }

const limpar = (v: string | null | undefined) => (v ?? "").replace(/^[\s"']+|[\s"']+$/g, "") || null;
const adminDb = async (): Promise<any> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export async function configKore(): Promise<Config> {
  if (cacheCfg && Date.now() - cacheCfg.em < 60_000) return cacheCfg.cfg;
  let salvos: Record<string, string> = {};
  try {
    const { data } = await (await adminDb()).from("integracoes_segredos").select("chave, valor").in("chave", ["KORE_USUARIO", "KORE_SENHA"]);
    salvos = Object.fromEntries((data || []).map((r: any) => [r.chave, r.valor]));
  } catch { /* sem a tabela: só ambiente */ }
  const envU = limpar(process.env.KORE_USUARIO);
  const envS = limpar(process.env.KORE_SENHA);
  const cfg: Config = envU && envS
    ? { usuario: envU, senha: envS, origem: "ambiente" }
    : { usuario: limpar(salvos.KORE_USUARIO), senha: limpar(salvos.KORE_SENHA), origem: salvos.KORE_USUARIO ? "tela" : null };
  cacheCfg = { em: Date.now(), cfg };
  return cfg;
}

export const koreConfigurado = async () => { const c = await configKore(); return !!(c.usuario && c.senha); };

export class ErroKore extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem); }
}

async function lerCorpo(res: Response): Promise<any> {
  const t = await res.text();
  if (!t) return null;
  try { return JSON.parse(t); } catch { return t; }
}

function mensagemErro(status: number, corpo: any): string {
  const m = typeof corpo === "string" ? corpo.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
    : corpo?.mensagem ?? corpo?.message ?? corpo?.erro ?? corpo?.detail ?? corpo?.txt ?? "";
  const base = status === 401 ? "A Kore recusou o acesso (usuário/senha ou token)"
    : status === 403 ? `A Kore recusou (IP ${IP_SAIDA_GESTAO} ainda não liberado pela Saitro, ou usuário sem permissão)`
    : status === 404 ? "Não encontrado na Kore"
    : status === 405 ? "Método não permitido pela Kore"
    : status === 429 ? "Limite de chamadas da Kore atingido; tente em alguns minutos"
    : `Erro da Kore (${status})`;
  return m ? `${base}: ${String(typeof m === "string" ? m : JSON.stringify(m)).slice(0, 300)}` : base;
}

const credenciais = (cfg: Config) => `username=${encodeURIComponent(cfg.usuario!)}&password=${encodeURIComponent(cfg.senha!)}`;

async function guardarToken(t: Token | null) {
  try {
    const db = await adminDb();
    if (!t) { await db.from("integracoes_segredos").delete().eq("chave", "KORE_TOKEN"); return; }
    await db.from("integracoes_segredos").upsert({ chave: "KORE_TOKEN", valor: JSON.stringify({ token: t.token, authorization: t.authorization, dono: t.dono }), updated_at: new Date().toISOString() });
  } catch { /* fica só na memória */ }
}

async function pedirToken(cfg: Config, limparAntes: boolean): Promise<Token> {
  if (limparAntes) await fetch(`${BASE}/token/clear/?${credenciais(cfg)}`, { headers: { Accept: "application/json" } }).catch(() => null);
  const res = await fetch(`${BASE}/token/?${credenciais(cfg)}`, { headers: { Accept: "application/json" } });
  const corpo = await lerCorpo(res);
  if (!res.ok || !corpo?.token) throw new ErroKore(res.ok ? 401 : res.status, mensagemErro(res.ok ? 401 : res.status, corpo));
  const t: Token = {
    token: String(corpo.token),
    authorization: String(corpo.Authorization ?? `Basic ${btoa(`${cfg.usuario}:${corpo.token}`)}`),
    dono: cfg.usuario!, usos: 0,
  };
  cacheToken = t;
  await guardarToken(t);
  return t;
}

async function token(novo = false): Promise<Token> {
  const cfg = await configKore();
  if (!cfg.usuario || !cfg.senha) throw new Error("Integração Kore não configurada (Configurações › Integrações).");
  if (!novo && cacheToken && cacheToken.dono === cfg.usuario) return cacheToken;
  if (!novo) {
    try {
      const { data } = await (await adminDb()).from("integracoes_segredos").select("valor").eq("chave", "KORE_TOKEN").maybeSingle();
      const salvo = data?.valor ? JSON.parse(data.valor) : null;
      if (salvo?.token && salvo.dono === cfg.usuario) { cacheToken = { ...salvo, usos: 0 }; return cacheToken!; }
    } catch { /* pede outro */ }
  }
  // Um token por usuário: limpa os antigos antes de pedir outro (exceto na primeira tentativa sem nada guardado).
  try { return await pedirToken(cfg, novo); }
  catch (e) { if (!novo) return pedirToken(cfg, true); throw e; }
}

/** Confere usuário/senha pedindo um token novo (tela de Integrações). */
export async function testarCredenciaisKore(): Promise<void> { cacheToken = null; await token(true); }

export async function koreFetch(caminho: string, opcoes: { metodo?: string; corpo?: unknown; resumo?: string } = {}): Promise<any> {
  const metodo = (opcoes.metodo ?? "GET").toUpperCase();
  if (metodo !== "GET") {
    const { modoTesteAtivo, registrarPrevia, resumoCorpo, ModoTesteBloqueado } = await import("@/lib/modo-teste.server");
    if (modoTesteAtivo()) {
      await registrarPrevia({ canal: "kore", destino: caminho, resumo: opcoes.resumo ?? `${metodo} ${caminho}`, conteudo: resumoCorpo(opcoes.corpo ?? null), bloqueado: true });
      throw new ModoTesteBloqueado(opcoes.resumo ?? "a ação na Kore");
    }
  }
  let renovou = false;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const t = await token();
    t.usos++;
    const res = await fetch(`${BASE}${caminho}`, {
      method: metodo,
      headers: {
        Authorization: t.authorization,
        Accept: "application/json",
        ...(opcoes.corpo !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
    // Token vencido ou no limite: limpa e pede outro, uma vez. 403 também pode ser IP não liberado; aí o novo token não muda nada.
    if ((res.status === 401 || res.status === 429 || (res.status === 403 && !renovou)) && !renovou) {
      renovou = true;
      cacheToken = null;
      await token(true);
      continue;
    }
    const dados = await lerCorpo(res);
    if (!res.ok) throw new ErroKore(res.status, mensagemErro(res.status, dados));
    return dados;
  }
  throw new ErroKore(429, mensagemErro(429, null));
}

const enc = encodeURIComponent;

/** Uma página de SIM Cards (10 por página na Kore). */
export async function listarSimsKore(pagina: number): Promise<{ sims: any[]; meta: any }> {
  const r = await koreFetch(`/simcards/?pagina=${pagina}`);
  return { sims: Array.isArray(r?.objetos) ? r.objetos : [], meta: r?.meta ?? null };
}

export const simKore = (msisdn: string) => koreFetch(`/simcards/${enc(msisdn)}/`);

/** Sessões de dados de um dia (AAAA-MM-DD); a Kore devolve um objeto {_0, _1, ...}. */
export async function sessoesDadosKore(msisdn: string, dia: string): Promise<any[]> {
  const r = await koreFetch(`/simcards/${enc(msisdn)}/consumo/dados/${enc(dia)}/`);
  if (Array.isArray(r)) return r;
  return r && typeof r === "object" ? Object.values(r).filter((x) => x && typeof x === "object") : [];
}

export const buscarDispositivoKore = (parametro: "iccid" | "msisdn" | "imsi" | "uid", valor: string) =>
  koreFetch(`/devices/search/${enc(parametro)}/${enc(valor)}`);

export const bloquearKore = (msisdns: string[], motivo: "administrativo" | "financeiro" = "administrativo") =>
  koreFetch(`/customer_care/bloquear/`, { metodo: "POST", corpo: { simcards: msisdns, motivo }, resumo: `bloquear ${msisdns.join(", ")} na Kore` });

export const desbloquearKore = (msisdns: string[]) =>
  koreFetch(`/customer_care/desbloquear/`, { metodo: "POST", corpo: { simcards: msisdns }, resumo: `desbloquear ${msisdns.join(", ")} na Kore` });

export const solicitacaoKore = (id: string) => koreFetch(`/customer_care/solicitacao/${enc(id)}/`);
