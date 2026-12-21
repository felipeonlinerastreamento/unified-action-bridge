/**
 * Integrações com as plataformas de rastreamento (só servidor, só leitura).
 *
 * Systemsat — "SSX Tracking Integration App" (cobrança adicional; criada pelo cliente no portal SSX):
 *   POST {base}/Login → token; POST {base}/Controlws/LastPosition/GetLastPositionsAllClients
 *   (todas as unidades da central, até 5000 por página, só para o usuário de integração da central);
 *   POST {base}/Controlws/HistoryPosition/List para o histórico.
 * YUV — API em api.cloud-services.yuv.com.br com Bearer token: GET /device (paginado, GET com corpo
 *   JSON, mesmo transporte da antiga integração da Gestão de eventos) e o histórico de posições.
 *
 * Credenciais: variáveis de ambiente RASTREIO_* ou, sem elas, as salvas por admins em
 * Configurações › Integrações (tabela integracoes_segredos, só service role).
 * Os nomes dos campos de resposta não são públicos: a leitura é tolerante (src/lib/rastreio.ts) e o
 * "Testar conexão" mostra um registro bruto para conferir o mapeamento.
 */
import {
  listaDaResposta, normalizarPosicao, tokenDaResposta, normalizarPonto, filtrarPorConsulta, maisRecente, fotoDoDia,
  PLATAFORMAS, NOME_PLATAFORMA, type Plataforma, type PosicaoRastreio, type PontoHistorico,
} from "./rastreio";
import { todaySP } from "./reconnect";

async function adminDb(): Promise<any> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

// ------------------------------------------------------------------ credenciais

export const CAMPOS_CONFIG: Record<Plataforma, { chave: string; rotulo: string; segredo?: boolean; opcional?: boolean; padrao?: string }[]> = {
  systemsat: [
    { chave: "RASTREIO_SSX_URL", rotulo: "Endereço da API", opcional: true, padrao: "https://integration.systemsatx.com.br" },
    { chave: "RASTREIO_SSX_USUARIO", rotulo: "Usuário de integração" },
    { chave: "RASTREIO_SSX_SENHA", rotulo: "Senha", segredo: true },
    { chave: "RASTREIO_SSX_HASH", rotulo: "Hash de autenticação (se o portal fornecer)", segredo: true, opcional: true },
  ],
  yuv: [
    { chave: "RASTREIO_YUV_URL", rotulo: "Endereço da API", opcional: true, padrao: "https://api.cloud-services.yuv.com.br" },
    { chave: "RASTREIO_YUV_TOKEN", rotulo: "Token da API (Bearer)", segredo: true },
  ],
};

type Config = Record<string, string | null>;
let cacheConfig: { em: number; valores: Config; origem: Record<string, "ambiente" | "tela"> } | null = null;

export async function configRastreio() {
  if (cacheConfig && Date.now() - cacheConfig.em < 60_000) return cacheConfig;
  const chaves = PLATAFORMAS.flatMap((p) => CAMPOS_CONFIG[p].map((c) => c.chave));
  const salvos = new Map<string, string>();
  try {
    const { data } = await (await adminDb()).from("integracoes_segredos").select("chave, valor").in("chave", chaves);
    for (const r of data ?? []) if (r?.valor) salvos.set(r.chave, String(r.valor));
  } catch { /* sem tabela: só ambiente */ }
  const valores: Config = {};
  const origem: Record<string, "ambiente" | "tela"> = {};
  for (const k of chaves) {
    const env = process.env[k];
    if (env) { valores[k] = env.trim(); origem[k] = "ambiente"; }
    else if (salvos.has(k)) { valores[k] = salvos.get(k)!.trim(); origem[k] = "tela"; }
    else valores[k] = null;
  }
  cacheConfig = { em: Date.now(), valores, origem };
  return cacheConfig;
}

const limpar = (v: string) => v.replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, "");

export function plataformaConfigurada(c: Config, p: Plataforma): boolean {
  return CAMPOS_CONFIG[p].every((f) => f.opcional || !!c[f.chave]);
}

/** Grava os campos informados; campo vazio apaga, campo ausente fica como está. */
export async function salvarConfigRastreio(p: Plataforma, campos: Record<string, string | undefined>, userId: string) {
  const db = await adminDb();
  for (const f of CAMPOS_CONFIG[p]) {
    const v = campos[f.chave];
    if (v === undefined) continue;
    const valor = f.chave.endsWith("_TOKEN") ? limpar(v).replace(/^bearer\s+/i, "") : limpar(v);
    if (!valor) await db.from("integracoes_segredos").delete().eq("chave", f.chave);
    else {
      const { error } = await db.from("integracoes_segredos").upsert({ chave: f.chave, valor, updated_by: userId, updated_at: new Date().toISOString() });
      if (error) throw new Error(`Não foi possível salvar (${error.message}).`);
    }
  }
  cacheConfig = null;
  tokenSsx = null;
  cacheLista.clear();
}

/** Situação para a tela (nunca devolve segredos, só se existem e de onde vêm). */
export async function situacaoConfig() {
  const c = await configRastreio();
  return PLATAFORMAS.map((p) => ({
    plataforma: p,
    nome: NOME_PLATAFORMA[p],
    configurada: plataformaConfigurada(c.valores, p),
    campos: CAMPOS_CONFIG[p].map((f) => ({
      chave: f.chave, rotulo: f.rotulo, segredo: !!f.segredo, opcional: !!f.opcional, padrao: f.padrao ?? null,
      preenchido: !!c.valores[f.chave], origem: c.origem[f.chave] ?? null,
      valor: f.segredo ? null : c.valores[f.chave],
    })),
  }));
}

// ------------------------------------------------------------------ HTTP comum

async function lerJson(res: Response): Promise<{ json: any; texto: string }> {
  const texto = await res.text();
  try { return { json: JSON.parse(texto), texto }; } catch { return { json: null, texto }; }
}

function mensagemErro(json: any, texto: string, status: number): string {
  const m = json?.Message || json?.message || json?.Error || json?.error || json?.Errors?.[0]?.Message || json?.title || texto?.slice(0, 200);
  return `${m || `HTTP ${status}`}`.slice(0, 300);
}

// ------------------------------------------------------------------ Systemsat (SSX)

let tokenSsx: { token: string; em: number } | null = null;

async function baseSsx() {
  const { valores } = await configRastreio();
  if (!plataformaConfigurada(valores, "systemsat")) throw new Error("Systemsat não configurada. Cadastre o usuário de integração em Configurações › Integrações.");
  return { base: (valores.RASTREIO_SSX_URL || "https://integration.systemsatx.com.br").replace(/\/+$/, ""), valores };
}

async function loginSsx(forcar = false): Promise<string> {
  if (!forcar && tokenSsx && Date.now() - tokenSsx.em < 50 * 60_000) return tokenSsx.token;
  const { base, valores } = await baseSsx();
  const corpo: Record<string, string> = { Username: valores.RASTREIO_SSX_USUARIO!, Password: valores.RASTREIO_SSX_SENHA! };
  if (valores.RASTREIO_SSX_HASH) corpo.HashAuth = valores.RASTREIO_SSX_HASH;
  const res = await fetch(`${base}/Login`, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(corpo), signal: AbortSignal.timeout(20_000),
  });
  const { json, texto } = await lerJson(res);
  if (!res.ok) throw new Error(`Systemsat recusou o login (${res.status}): ${mensagemErro(json, texto, res.status)}`);
  const token = tokenDaResposta(json ?? texto);
  if (!token) throw new Error(`Systemsat: login sem token na resposta (${texto.slice(0, 150)}).`);
  tokenSsx = { token, em: Date.now() };
  return token;
}

async function postSsx(caminho: string, corpo: unknown): Promise<any> {
  const { base } = await baseSsx();
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const token = await loginSsx(tentativa > 0);
    const res = await fetch(`${base}${caminho}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(corpo), signal: AbortSignal.timeout(60_000),
    });
    const { json, texto } = await lerJson(res);
    if (res.status === 401 && tentativa === 0) continue; // token vencido: novo login
    if (!res.ok) throw new Error(`Systemsat ${caminho} (${res.status}): ${mensagemErro(json, texto, res.status)}`);
    return json;
  }
  throw new Error("Systemsat: acesso negado depois de renovar o login.");
}

/** Últimas posições de todas as unidades da central (páginas de 5000). */
async function listarSsx(): Promise<unknown[]> {
  const todos: unknown[] = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const json = await postSsx("/Controlws/LastPosition/GetLastPositionsAllClients", { PageNumber: pagina, PageSize: 5000 });
    const lista = listaDaResposta(json);
    todos.push(...lista);
    if (lista.length < 5000) break;
  }
  return todos;
}

// ------------------------------------------------------------------ YUV

async function baseYuv() {
  const { valores } = await configRastreio();
  if (!plataformaConfigurada(valores, "yuv")) throw new Error("YUV não configurada. Cadastre o token da API em Configurações › Integrações.");
  const { normalizeYuvBase } = await import("@/lib/ge/api-sync.server");
  return { base: normalizeYuvBase(valores.RASTREIO_YUV_URL), token: valores.RASTREIO_YUV_TOKEN! };
}

async function getYuv(caminho: string, corpo: Record<string, unknown>): Promise<any> {
  const { base, token } = await baseYuv();
  const { yuvGetWithBody } = await import("@/lib/ge/api-sync.server");
  const r = await yuvGetWithBody(`${base}${caminho}`, token, corpo, 30_000);
  let json: any = null;
  try { json = JSON.parse(r.text); } catch { /* não-JSON */ }
  if (r.status === 404) return { data: [] };
  if (r.status === 401 || r.status === 403) throw new Error(`YUV recusou o token (${r.status}). Confira o token em Configurações › Integrações.`);
  if (r.status === 429) throw new Error("YUV pediu uma pausa (muitas consultas). Tente de novo em 1 minuto.");
  if (r.status < 200 || r.status >= 300) throw new Error(`YUV ${caminho} (${r.status}): ${mensagemErro(json, r.text, r.status)}`);
  return json;
}

/** Todos os equipamentos (páginas de /device, buscadas 4 por vez). */
async function listarYuv(): Promise<unknown[]> {
  const primeira = await getYuv("/device", { page: 1 });
  const todos: unknown[] = [...listaDaResposta(primeira)];
  const ultima = Math.min(Number(primeira?.lastPage ?? primeira?.last_page ?? primeira?.totalPages ?? 1) || 1, 300);
  for (let p = 2; p <= ultima; p += 4) {
    const lote = await Promise.all([p, p + 1, p + 2, p + 3].filter((x) => x <= ultima).map((x) => getYuv("/device", { page: x }).then(listaDaResposta)));
    for (const l of lote) todos.push(...l);
  }
  return todos;
}

// ------------------------------------------------------------------ consultas

const cacheLista = new Map<Plataforma, { em: number; brutos: unknown[] }>();
const VALIDADE_CACHE_MS = 90_000;

/** Registros brutos de uma plataforma (cache curto: a tela, o robô e os relatórios reusam). */
export async function brutosDaPlataforma(p: Plataforma, forcar = false): Promise<unknown[]> {
  const c = cacheLista.get(p);
  if (!forcar && c && Date.now() - c.em < VALIDADE_CACHE_MS) return c.brutos;
  const brutos = p === "systemsat" ? await listarSsx() : await listarYuv();
  cacheLista.set(p, { em: Date.now(), brutos });
  return brutos;
}

export async function posicoesDaPlataforma(p: Plataforma, forcar = false): Promise<PosicaoRastreio[]> {
  const brutos = await brutosDaPlataforma(p, forcar);
  const posicoes = brutos.map((r) => normalizarPosicao(p, r));
  void gravarFoto(p, posicoes);
  return posicoes;
}

/** Posições das plataformas configuradas; uma falha não derruba a outra. */
export async function todasPosicoes(opcoes: { plataformas?: Plataforma[]; forcar?: boolean } = {}) {
  const { valores } = await configRastreio();
  const alvo = (opcoes.plataformas ?? PLATAFORMAS).filter((p) => plataformaConfigurada(valores, p));
  const resultados = await Promise.allSettled(alvo.map((p) => posicoesDaPlataforma(p, opcoes.forcar)));
  const posicoes: PosicaoRastreio[] = [];
  const erros: { plataforma: Plataforma; erro: string }[] = [];
  resultados.forEach((r, i) => {
    if (r.status === "fulfilled") posicoes.push(...r.value);
    else erros.push({ plataforma: alvo[i], erro: r.reason instanceof Error ? r.reason.message : String(r.reason) });
  });
  return { posicoes, erros, configuradas: alvo };
}

/** Placa ou IMEI nas duas plataformas: a posição mais recente e as demais encontradas. */
export async function acharNaPlataforma(consulta: string) {
  const { posicoes, erros, configuradas } = await todasPosicoes();
  const achadas = filtrarPorConsulta(posicoes, consulta);
  return { posicao: maisRecente(achadas), outras: achadas.length, erros, configuradas };
}

/** Uma linha por dia e plataforma com as faixas de comunicação (evolução). Nunca falha a consulta. */
async function gravarFoto(p: Plataforma, posicoes: PosicaoRastreio[]) {
  try {
    if (!posicoes.length) return;
    const f = fotoDoDia(posicoes, p);
    await (await adminDb()).from("rastreio_fotos").upsert({ dia: todaySP(), ...f, atualizado_em: new Date().toISOString() }, { onConflict: "dia,plataforma" });
  } catch (e) {
    console.error("[rastreio] foto do dia", e instanceof Error ? e.message : e);
  }
}

export type OrigemTeste = "finalizacao" | "robo" | "manual";

export async function registrarTeste(t: {
  consulta: string; posicao: PosicaoRastreio | null; veredito: string; minutos: number | null; texto: string;
  origem: OrigemTeste; tecnico?: string | null; ticketId?: string | null; chatId?: string | null; criadoPor?: string | null;
}) {
  try {
    const p = t.posicao;
    const { data } = await (await adminDb()).from("rastreio_testes").insert({
      consulta: t.consulta.slice(0, 80), plataforma: p?.plataforma ?? null, placa: p?.placa || null, equipamento: p?.equipamento || null,
      cliente: p?.cliente || null, veredito: t.veredito, ultima_comunicacao: p?.ultimaComunicacao ?? null, minutos_atraso: t.minutos,
      ignicao: p?.ignicao ?? null, lat: p?.lat ?? null, lng: p?.lng ?? null, endereco: p?.endereco ?? null, texto: t.texto,
      origem: t.origem, tecnico: t.tecnico ?? null, ticket_id: t.ticketId ?? null, chat_id: t.chatId ?? null, criado_por: t.criadoPor ?? null,
    }).select("id").maybeSingle();
    return data?.id as string | undefined;
  } catch (e) {
    console.error("[rastreio] registrar teste", e instanceof Error ? e.message : e);
    return undefined;
  }
}

// ------------------------------------------------------------------ histórico

/** Histórico de posições de uma unidade (placa/IMEI) entre duas datas, na plataforma onde ela está. */
export async function historicoDaUnidade(consulta: string, inicio: string, fim: string): Promise<{ plataforma: Plataforma; posicao: PosicaoRastreio; pontos: PontoHistorico[]; brutos: number }> {
  const { posicao, erros } = await acharNaPlataforma(consulta);
  if (!posicao) throw new Error(erros.length ? `Não encontrei ${consulta}: ${erros.map((e) => `${NOME_PLATAFORMA[e.plataforma]}: ${e.erro}`).join(" · ")}` : `Não encontrei ${consulta} na Systemsat nem na YUV.`);
  let brutos: unknown[] = [];
  if (posicao.plataforma === "systemsat") {
    // Campos do HistoryListParameter não são públicos: vão os nomes mais prováveis juntos (os não usados são ignorados).
    const origem = (cacheLista.get("systemsat")?.brutos ?? []).find((r) => normalizarPosicao("systemsat", r).equipamento === posicao.equipamento) as any;
    const codCliente = origem?.ClientIntegrationCode ?? origem?.ClientCode ?? undefined;
    const json = await postSsx("/Controlws/HistoryPosition/List", {
      ClientIntegrationCode: codCliente,
      TrackedUnitIntegrationCode: posicao.identificador || posicao.placa,
      TrackedUnit: posicao.identificador || posicao.placa,
      LicensePlate: posicao.placa,
      TrackerSerialNumber: posicao.equipamento,
      StartDatePosition: inicio, EndDatePosition: fim,
      StartDate: inicio, EndDate: fim,
    });
    brutos = listaDaResposta(json);
  } else {
    for (let pagina = 1; pagina <= 20; pagina++) {
      const json = await getYuv("/position", { deviceImei: posicao.equipamento, startDate: inicio, endDate: fim, page: pagina });
      const lista = listaDaResposta(json);
      brutos.push(...lista);
      const ultima = Number(json?.lastPage ?? json?.last_page ?? 1) || 1;
      if (!lista.length || pagina >= ultima) break;
    }
  }
  const pontos = brutos.map(normalizarPonto).filter((p): p is PontoHistorico => !!p);
  return { plataforma: posicao.plataforma, posicao, pontos, brutos: brutos.length };
}

/** Testar conexão: total de registros e um exemplo bruto (cortado) para conferir os campos. */
export async function testarPlataforma(p: Plataforma) {
  const t0 = Date.now();
  const brutos = await brutosDaPlataforma(p, true);
  const exemplo = brutos[0] ?? null;
  const normalizado = exemplo ? normalizarPosicao(p, exemplo) : null;
  const comData = brutos.slice(0, 200).filter((r) => normalizarPosicao(p, r).ultimaComunicacao).length;
  return {
    ok: true, total: brutos.length, ms: Date.now() - t0,
    exemplo: exemplo ? JSON.stringify(exemplo, null, 2).slice(0, 4000) : null,
    normalizado,
    avisoCampos: brutos.length && !comData ? "Nenhum dos primeiros registros trouxe data de comunicação reconhecida: confira o exemplo e avise para ajustar o mapeamento." : null,
  };
}
