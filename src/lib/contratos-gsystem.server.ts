/**
 * Contratos › GSystem (servidor, service role). Lê os anexos da área Clientes do GSystem (GET /anexos, só leitura),
 * guarda o espelho em contratos_gsystem_anexos/clientes, abre cada PDF de contrato para procurar sinais de
 * assinatura e, quando pedido, importa os contratos para public.contratos (provedor 'gsystem').
 * Regras puras em src/lib/contratos-gsystem.ts.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  assinaturaDoAnexo, chaveNomeCliente, contarSituacoes, ehDocumentoDeContrato, evidenciaDoPdf, linhaDoAnexo, situacaoDoCliente, statusImportado,
  TIPOS_DE_CONTRATO, type Assinatura, type ClienteResumo, type DocResumo, type TipoAnexo,
} from "@/lib/contratos-gsystem";
import { soDigitos } from "@/lib/contratos";

const db = supabaseAdmin as any;
const MAX_PDF = 25 * 1024 * 1024;

async function todas<T = any>(tabela: string, cols: string, filtro?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(tabela).select(cols).order(tabela === "contratos_gsystem_anexos" ? "codigo" : tabela === "crm_posvenda_carteira" ? "id" : "cliente_key").range(from, from + 999);
    if (filtro) q = filtro(q);
    const { data, error } = await q;
    if (error) throw new Error(`${tabela}: ${error.message}`);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Busca a lista completa de anexos e de clientes no GSystem e atualiza o espelho. */
export async function atualizarListaGsystem() {
  const { gsystemApiFetch, gsystemFetchAllPages, listGSystemClientes } = await import("@/lib/gsystem-api.server");
  // O GET /anexos devolve tudo de uma vez (ignora Limit); se um dia vier paginado, segue o cursor.
  const r: any = await gsystemApiFetch("/anexos", "GET");
  const itens: any[] = Array.isArray(r) ? r : r?.Pagination?.HasMore ? await gsystemFetchAllPages("/anexos") : (r?.Items ?? []);
  const linhas = itens.map(linhaDoAnexo).filter((x): x is NonNullable<typeof x> => !!x);

  const existentes = new Map<number, { nome: string; url: string | null }>();
  for (const e of await todas<any>("contratos_gsystem_anexos", "codigo, nome, url")) existentes.set(e.codigo, e);
  const agora = new Date().toISOString();
  let novos = 0, mudaram = 0;
  // Anexo novo ou trocado (nome/arquivo) volta a ser lido (assinatura null); os outros mantêm a leitura feita.
  // Dois lotes separados: num upsert com objetos de chaves diferentes, as colunas que faltam viram null.
  const reler: any[] = [], manter: any[] = [];
  for (const l of linhas) {
    const e = existentes.get(l.codigo);
    if (!e) novos++;
    const mudou = !!e && (e.nome !== l.nome || e.url !== l.url);
    if (mudou) mudaram++;
    if (!e || mudou) reler.push({ ...l, assinatura: null, evidencia: null, lido_em: null, atualizado_em: agora });
    else manter.push({ ...l, atualizado_em: agora });
  }
  for (const grupo of [reler, manter]) {
    for (let i = 0; i < grupo.length; i += 500) {
      const { error } = await db.from("contratos_gsystem_anexos").upsert(grupo.slice(i, i + 500), { onConflict: "codigo" });
      if (error) throw new Error(`Falha ao gravar o espelho dos anexos: ${error.message}`);
    }
  }

  const clientes = await listGSystemClientes();
  const linhasCli = clientes.map((c: any) => ({
    cliente_key: String(c?.Codigo ?? c?.Key ?? "").trim(),
    nome: String(c?.Nome || c?.DisplayName || "").trim(),
    documento: soDigitos(c?.CPF || c?.CNPJ || c?.CPFCNPJ || ""),
    contrato_cadastro: c?.Contrato == null ? null : String(c.Contrato),
    atualizado_em: agora,
  })).filter((c) => c.cliente_key);
  for (let i = 0; i < linhasCli.length; i += 500) {
    const { error } = await db.from("contratos_gsystem_clientes").upsert(linhasCli.slice(i, i + 500), { onConflict: "cliente_key" });
    if (error) throw new Error(`Falha ao gravar os clientes do GSystem: ${error.message}`);
  }
  return { anexosGsystem: itens.length, anexosClientes: linhas.length, novos, mudaram, clientes: linhasCli.length };
}

function inflarZlib(zlib: typeof import("node:zlib")) {
  return (b: Uint8Array): Uint8Array | null => {
    try { return new Uint8Array(zlib.inflateSync(b)); } catch { /* tenta sem cabeçalho */ }
    try { return new Uint8Array(zlib.inflateRawSync(b)); } catch { return null; }
  };
}

/** Só baixa arquivos do armazenamento do GSystem (Backblaze), por https. */
export function urlPermitida(url: string | null): boolean {
  if (!url) return false;
  try { const u = new URL(url); return u.protocol === "https:" && /(^|\.)backblazeb2\.com$/i.test(u.hostname); } catch { return false; }
}

async function baixar(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`arquivo respondeu ${res.status}`);
  const tam = Number(res.headers.get("content-length") || 0);
  if (tam > MAX_PDF) throw new Error(`arquivo grande demais (${Math.round(tam / 1048576)} MB)`);
  const b = new Uint8Array(await res.arrayBuffer());
  if (b.length > MAX_PDF) throw new Error("arquivo grande demais");
  return b;
}

/** Lê os anexos ainda não lidos (assinatura null) até o tempo acabar. */
export async function lerAnexosPendentes(limiteMs = 20_000) {
  const inicio = Date.now();
  const zlib = await import("node:zlib");
  const inflar = inflarZlib(zlib);
  let lidos = 0;
  const marcar = async (codigo: number, a: { assinatura: Assinatura; evidencia: string }) => {
    const { error } = await db.from("contratos_gsystem_anexos").update({ ...a, lido_em: new Date().toISOString() }).eq("codigo", codigo);
    if (error) throw new Error(`Falha ao gravar a leitura do anexo ${codigo}: ${error.message}`);
    lidos++;
  };
  // Os que não são contrato não precisam de arquivo: resolve todos de uma vez.
  const { error: e1 } = await db.from("contratos_gsystem_anexos").update({ assinatura: "nao_se_aplica", evidencia: "Não é contrato", lido_em: new Date().toISOString() })
    .is("assinatura", null).not("tipo", "in", `(${TIPOS_DE_CONTRATO.join(",")})`);
  if (e1) throw new Error(e1.message);
  while (Date.now() - inicio < limiteMs) {
    const { data: pend, error } = await db.from("contratos_gsystem_anexos").select("codigo, nome, extensao, tipo, url").is("assinatura", null).order("codigo").limit(25);
    if (error) throw new Error(error.message);
    if (!pend?.length) break;
    for (const a of pend) {
      if (Date.now() - inicio >= limiteMs) break;
      const base = { nome: a.nome, extensao: a.extensao, tipo: a.tipo as TipoAnexo };
      if (a.extensao !== ".pdf") { await marcar(a.codigo, assinaturaDoAnexo(base, null)); continue; }
      if (!urlPermitida(a.url)) { await marcar(a.codigo, assinaturaDoAnexo(base, null, "Endereço do arquivo fora do armazenamento do GSystem")); continue; }
      try {
        const bytes = await baixar(a.url);
        await marcar(a.codigo, assinaturaDoAnexo(base, evidenciaDoPdf(bytes, inflar)));
      } catch (e: any) {
        await marcar(a.codigo, assinaturaDoAnexo(base, null, String(e?.message ?? e)));
      }
    }
  }
  const { count } = await db.from("contratos_gsystem_anexos").select("codigo", { count: "exact", head: true }).is("assinatura", null);
  return { lidos, faltam: count ?? 0 };
}

/** Uma rodada (~20 s): atualiza a lista quando pedido e lê os arquivos pendentes. */
export async function rodadaContratosGsystem(opts: { atualizarLista: boolean; limiteMs?: number }) {
  const inicio = Date.now();
  const lista = opts.atualizarLista ? await atualizarListaGsystem() : null;
  const resto = Math.max(3_000, (opts.limiteMs ?? 20_000) - (Date.now() - inicio));
  const leitura = await lerAnexosPendentes(resto);
  return { lista, ...leitura };
}


/** Situação de cada cliente (carteira do Pós-venda + quem tem contrato no GSystem fora dela) e os totais. */
/** Nomes dos clientes com algum rastreador "Vinculado" no GSystem (os ativos que o GSystem conta). */
async function clientesComRastreadorVinculado(): Promise<Set<string>> {
  const nomes = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("gsystem_equipamentos").select("codigo, cliente:raw->>Cliente")
      .eq("raw->>Status", "Vinculado").order("codigo").range(from, from + 999);
    if (error) throw new Error(`gsystem_equipamentos: ${error.message}`);
    for (const r of data || []) { const k = chaveNomeCliente((r as any).cliente); if (k) nomes.add(k); }
    if (!data || data.length < 1000) break;
  }
  return nomes;
}

export async function resumoContratosGsystem() {
  const [carteira, clientes, anexos, vinculados] = await Promise.all([
    todas<any>("crm_posvenda_carteira", "gsystem_cliente_key, nome, documento, ativo", (q) => q.eq("ativo", true)),
    todas<any>("contratos_gsystem_clientes", "cliente_key, nome, documento, contrato_cadastro"),
    todas<any>("contratos_gsystem_anexos", "codigo, cliente_key, nome, tipo, assinatura, evidencia, data_anexo, url, contrato_id, lido_em"),
    clientesComRastreadorVinculado(),
  ]);
  const ativo = (nome: string | null | undefined, key?: string) =>
    vinculados.has(chaveNomeCliente(nome)) || (!!key && vinculados.has(chaveNomeCliente((cli.get(key) as any)?.nome)));
  const cli = new Map(clientes.map((c: any) => [c.cliente_key, c]));
  const docs = new Map<string, DocResumo[]>();
  for (const a of anexos) {
    if (!ehDocumentoDeContrato(a.tipo)) continue;
    const l = docs.get(a.cliente_key) ?? [];
    l.push({ codigo: a.codigo, nome: a.nome, tipo: a.tipo, assinatura: a.assinatura, evidencia: a.evidencia, data: a.data_anexo, url: a.url, contrato_id: a.contrato_id });
    docs.set(a.cliente_key, l);
  }
  const linhas: ClienteResumo[] = [];
  const vistos = new Set<string>();
  for (const c of carteira) {
    const key = String(c.gsystem_cliente_key ?? "").trim();
    if (key) vistos.add(key);
    const d = key ? docs.get(key) ?? [] : [];
    linhas.push({
      cliente_key: key, nome: c.nome, documento: c.documento ?? "", na_carteira: true, contrato_cadastro: key ? cli.get(key)?.contrato_cadastro ?? null : null,
      ativo_gsystem: ativo(c.nome, key),
      situacao: situacaoDoCliente(d.map((x) => ({ cliente_key: key, tipo: x.tipo, assinatura: x.assinatura }))), documentos: d,
    });
  }
  for (const [key, d] of docs) {
    if (vistos.has(key)) continue;
    const g: any = cli.get(key);
    linhas.push({
      cliente_key: key, nome: g?.nome || `Cliente ${key} do GSystem`, documento: g?.documento ?? "", na_carteira: false, contrato_cadastro: g?.contrato_cadastro ?? null,
      ativo_gsystem: ativo(g?.nome, key),
      situacao: situacaoDoCliente(d.map((x) => ({ cliente_key: key, tipo: x.tipo, assinatura: x.assinatura }))), documentos: d,
    });
  }
  // Ativo no GSystem que não está na carteira nem tem documento de contrato: entra como "sem contrato".
  for (const c of clientes) {
    const key = String(c.cliente_key ?? "");
    if (!key || vistos.has(key) || docs.has(key) || !vinculados.has(chaveNomeCliente(c.nome))) continue;
    vistos.add(key);
    linhas.push({ cliente_key: key, nome: c.nome, documento: c.documento ?? "", na_carteira: false, contrato_cadastro: c.contrato_cadastro ?? null, ativo_gsystem: true, situacao: "sem_contrato", documentos: [] });
  }
  const daCarteira = linhas.filter((l) => l.na_carteira);
  const docsContrato = anexos.filter((a: any) => ehDocumentoDeContrato(a.tipo));
  return {
    totaisCarteira: contarSituacoes(daCarteira.map((l) => l.situacao)),
    clientesCarteira: daCarteira.length,
    clientesAtivosGsystem: linhas.filter((l) => l.ativo_gsystem).length,
    clientesForaDaCarteiraComContrato: linhas.length - daCarteira.length,
    anexosClientes: anexos.length,
    documentosDeContrato: docsContrato.length,
    faltamLer: anexos.filter((a: any) => a.assinatura == null).length,
    paraImportar: docsContrato.filter((a: any) => a.assinatura != null && !a.contrato_id).length,
    jaImportados: docsContrato.filter((a: any) => !!a.contrato_id).length,
    ultimaLeitura: anexos.reduce((m: string | null, a: any) => (a.lido_em && (!m || a.lido_em > m) ? a.lido_em : m), null as string | null),
    linhas,
  };
}

/** Importa para public.contratos os documentos de contrato já lidos e ainda não importados. */
export async function importarContratosGsystem(opts: { escaneadoComoAssinado: boolean; userId: string; limite?: number }) {
  const { data: pend, error } = await db.from("contratos_gsystem_anexos")
    .select("codigo, cliente_key, nome, extensao, tipo, assinatura, evidencia, data_anexo, url, observacao, colaborador")
    .in("tipo", TIPOS_DE_CONTRATO).not("assinatura", "is", null).is("contrato_id", null).order("codigo").limit(opts.limite ?? 300);
  if (error) throw new Error(error.message);
  if (!pend?.length) return { importados: 0, assinados: 0, naoAssinados: 0, faltam: 0 };
  // Já importado antes (a ligação do espelho pode ter se perdido): só religa.
  const { data: ja } = await db.from("contratos").select("id, provedor_documento_id").eq("provedor", "gsystem").in("provedor_documento_id", pend.map((a: any) => String(a.codigo)));
  const jaPor = new Map((ja || []).map((c: any) => [c.provedor_documento_id, c.id]));
  const keys = [...new Set(pend.map((a: any) => a.cliente_key))];
  const [{ data: cli }, { data: cart }] = await Promise.all([
    db.from("contratos_gsystem_clientes").select("cliente_key, nome, documento").in("cliente_key", keys),
    db.from("crm_posvenda_carteira").select("gsystem_cliente_key, nome, documento").in("gsystem_cliente_key", keys),
  ]);
  const cliPor = new Map<string, any>();
  for (const c of cart || []) cliPor.set(String(c.gsystem_cliente_key), { nome: c.nome, documento: c.documento });
  for (const c of cli || []) if (c.nome) cliPor.set(c.cliente_key, { nome: c.nome, documento: c.documento || cliPor.get(c.cliente_key)?.documento || "" });

  let assinados = 0, naoAssinados = 0;
  const novos: any[] = [];
  for (const a of pend) {
    if (jaPor.has(String(a.codigo))) continue;
    const c = cliPor.get(a.cliente_key) ?? { nome: `Cliente ${a.cliente_key} do GSystem`, documento: "" };
    const status = statusImportado(a.assinatura, opts.escaneadoComoAssinado);
    if (status === "assinado") assinados++; else naoAssinados++;
    const termo = a.tipo === "aditivo" || a.tipo === "termo";
    novos.push({
      status, cliente_nome: c.nome, cliente_documento: soDigitos(c.documento), categoria: "cliente", pasta: null,
      tipo_documento: termo ? "termo" : "contrato", modelo_termo_nome: termo ? a.nome : null,
      provedor: "gsystem", provedor_documento_id: String(a.codigo), arquivo_assinado_url: a.url,
      assinado_em: status === "assinado" ? a.data_anexo : null, assinatura_canal: status === "assinado" ? "gsystem" : null,
      dados: {
        importado: true, origem: "gsystem", gsystem_cliente_key: a.cliente_key, gsystem_anexo: a.codigo, arquivo: `${a.nome}${a.extensao}`,
        tipo_gsystem: a.tipo, assinatura: a.assinatura, evidencia: a.evidencia, anexado_em: a.data_anexo, anexado_por: a.colaborador, observacao: a.observacao,
      },
      created_by: opts.userId,
    });
  }
  let importados = 0;
  for (let i = 0; i < novos.length; i += 100) {
    const { data: ins, error: e2 } = await db.from("contratos").insert(novos.slice(i, i + 100)).select("id, provedor_documento_id, status");
    if (e2) throw new Error(`Falha ao gravar os contratos: ${e2.message}`);
    for (const x of ins || []) jaPor.set(x.provedor_documento_id, x.id);
    const eventos = (ins || []).map((x: any) => ({
      contrato_id: x.id, tipo: "importado_gsystem", user_id: opts.userId,
      descricao: `Importado do GSystem (anexo ${x.provedor_documento_id}) como ${x.status === "assinado" ? "assinado" : "sem assinatura"}`,
    }));
    if (eventos.length) await db.from("contratos_eventos").insert(eventos);
    importados += ins?.length ?? 0;
  }
  for (const a of pend) {
    const id = jaPor.get(String(a.codigo));
    if (id) await db.from("contratos_gsystem_anexos").update({ contrato_id: id }).eq("codigo", a.codigo);
  }
  const { count } = await db.from("contratos_gsystem_anexos").select("codigo", { count: "exact", head: true })
    .in("tipo", TIPOS_DE_CONTRATO).not("assinatura", "is", null).is("contrato_id", null);
  return { importados, assinados, naoAssinados, faltam: count ?? 0 };
}

/** Marca à mão um contrato importado do GSystem como assinado ou sem assinatura. */
export async function marcarAssinaturaGsystem(id: string, assinado: boolean, userId: string) {
  const { data: c } = await db.from("contratos").select("id, provedor, status, dados").eq("id", id).maybeSingle();
  if (!c || c.provedor !== "gsystem") throw new Error("Só contratos trazidos do GSystem podem ser marcados assim.");
  if (!["assinado", "nao_assinado"].includes(c.status)) throw new Error("Este contrato está cancelado.");
  const status = assinado ? "assinado" : "nao_assinado";
  if (c.status === status) return { ok: true };
  const { error } = await db.from("contratos").update({
    status, assinado_em: assinado ? c.dados?.anexado_em ?? new Date().toISOString() : null, assinatura_canal: assinado ? "manual" : null,
  }).eq("id", id);
  if (error) throw new Error(error.message);
  await db.from("contratos_eventos").insert({ contrato_id: id, tipo: assinado ? "marcado_assinado" : "marcado_nao_assinado", user_id: userId, descricao: null });
  return { ok: true };
}

/**
 * Liga um documento do GSystem a um contrato do Autentique que é o mesmo documento (ou desfaz, com autentiqueId null).
 * O do GSystem guarda dados.mesmo_que e sai da lista; o do Autentique guarda o arquivo do GSystem em dados.gsystem
 * e, se ainda não tem cliente (importado sem CNPJ), recebe o nome e o CPF/CNPJ do cliente do GSystem.
 */
export async function marcarMesmoContrato(gsystemId: string, autentiqueId: string | null, userId: string) {
  const { data: g } = await db.from("contratos").select("id, numero, provedor, cliente_nome, cliente_documento, arquivo_assinado_url, dados").eq("id", gsystemId).maybeSingle();
  if (!g || g.provedor !== "gsystem") throw new Error("Escolha um documento trazido do GSystem.");
  const anterior: string | null = g.dados?.mesmo_que ?? null;
  if (anterior === autentiqueId) return { ok: true };
  if (autentiqueId) {
    const { data: a } = await db.from("contratos").select("id, numero, provedor, cliente_documento, dados").eq("id", autentiqueId).maybeSingle();
    if (!a || a.provedor !== "autentique") throw new Error("Escolha um contrato do Autentique.");
    const extra: Record<string, unknown> = {
      dados: { ...(a.dados || {}), gsystem: { contrato_id: g.id, numero: g.numero, arquivo: g.dados?.arquivo ?? null, url: g.arquivo_assinado_url, cliente_key: g.dados?.gsystem_cliente_key ?? null } },
    };
    if (a.dados?.importado && !String(a.cliente_documento ?? "").trim() && g.cliente_documento) {
      Object.assign(extra, { cliente_nome: g.cliente_nome, cliente_documento: g.cliente_documento });
    }
    const { error: e1 } = await db.from("contratos").update(extra).eq("id", a.id);
    if (e1) throw new Error(e1.message);
    await db.from("contratos_eventos").insert({ contrato_id: a.id, tipo: "ligado_gsystem", user_id: userId, descricao: `Mesmo documento que o nº ${g.numero} do GSystem (${g.dados?.arquivo ?? "arquivo"})` });
  }
  if (anterior) {
    const { data: velho } = await db.from("contratos").select("id, dados").eq("id", anterior).maybeSingle();
    if (velho?.dados?.gsystem?.contrato_id === g.id) {
      const { gsystem: _g, ...resto } = velho.dados;
      await db.from("contratos").update({ dados: resto }).eq("id", velho.id);
    }
  }
  const dados = { ...(g.dados || {}) };
  if (autentiqueId) dados.mesmo_que = autentiqueId; else delete dados.mesmo_que;
  const { error } = await db.from("contratos").update({ dados }).eq("id", g.id);
  if (error) throw new Error(error.message);
  await db.from("contratos_eventos").insert({ contrato_id: g.id, tipo: autentiqueId ? "ligado_autentique" : "desligado_autentique", user_id: userId, descricao: null });
  return { ok: true };
}
