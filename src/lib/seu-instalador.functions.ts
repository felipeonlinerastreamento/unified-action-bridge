import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MIN_FINAL, finalParaBusca, resolverSerie } from "./serie-final";

/** Base da API do Seu Instalador (SEU_INSTALADOR_API_BASE quando ele sair do Lovable). */
// Lido só no servidor (dentro das funções), nunca no carregamento do módulo no navegador.
function apiBase(): string {
  return (
    (process.env.SEU_INSTALADOR_API_BASE || "").trim().replace(/\/+$/, "") ||
    "https://seuinstalador-com-br.lovable.app/api/public/integrations/v1"
  );
}

type CallOptions = {
  path: string;
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  query?: Record<string, string | number | undefined | null>;
  body?: unknown;
  idempotencyKey?: string;
  userName: string;
};

function buildUrl(path: string, query?: CallOptions["query"]) {
  const url = new URL(`${apiBase()}${path}`);
  for (const [k, v] of Object.entries(query || {})) {
    if (v === undefined || v === null || v === "") continue;
    url.searchParams.set(k, String(v));
  }
  return url.toString();
}

function messageForStatus(status: number, apiMessage?: string, retryAfter?: string | null) {
  if (apiMessage && status !== 401 && status !== 429 && status !== 500) return apiMessage;
  switch (status) {
    case 400:
      return "Dados inválidos. Revise as informações e tente novamente.";
    case 401:
      return "Chave de integração ausente ou incorreta. Fale com o administrador.";
    case 404:
      return "Registro não encontrado no Seu Instalador.";
    case 409:
      return "Conflito: já existe agendamento nesse horário ou com esse identificador.";
    case 429:
      return `Muitas solicitações. Aguarde ${retryAfter || "alguns"} segundos e tente novamente.`;
    case 500:
      return "Falha interna no Seu Instalador. Tente novamente em instantes.";
    default:
      return apiMessage || `Falha na comunicação com o Seu Instalador (${status}).`;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callApi<T>(opts: CallOptions): Promise<T> {
  const key = process.env["SEU_INSTALADOR_INTEGRATION_API_KEY"];
  if (!key) {
    throw new Error("A integração com o Seu Instalador ainda não foi configurada (chave de acesso ausente).");
  }
  const method = opts.method || "GET";
  // Mutações sempre com Idempotency-Key; a mesma chave é reaproveitada na repetição.
  const idempotencyKey = method !== "GET" ? opts.idempotencyKey || crypto.randomUUID() : undefined;
  const url = buildUrl(opts.path, opts.query);
  const bodyText = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    const headers: Record<string, string> = {
      "X-Integration-Key": key,
      "X-External-User-Name": opts.userName,
      "X-Request-Id": crypto.randomUUID(),
    };
    if (bodyText !== undefined) headers["Content-Type"] = "application/json";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

    let response: Response;
    try {
      response = await fetch(url, { method, headers, body: bodyText, signal: AbortSignal.timeout(25_000) });
    } catch {
      if (attempt === 0) { await sleep(800); continue; }
      throw new Error("Não foi possível falar com o Seu Instalador. Verifique a conexão e tente novamente.");
    }

    const text = await response.text();
    let payload: any = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }

    if (response.status === 429 && attempt === 0) {
      const ra = Number(response.headers.get("Retry-After"));
      const wait = Number.isFinite(ra) && ra > 0 ? ra : 2;
      if (wait <= 10) { await sleep(wait * 1000); continue; }
    }

    if (!response.ok || payload?.success === false) {
      const apiMessage = payload?.error?.message || payload?.message;
      if (response.status === 404 && /endpoint/i.test(String(apiMessage || ""))) {
        throw new Error("Este recurso ainda não foi liberado pelo Seu Instalador na integração.");
      }
      throw new Error(messageForStatus(response.status, apiMessage, response.headers.get("Retry-After")));
    }
    if (payload === null && text.trim().startsWith("<")) {
      throw new Error("Este recurso ainda não foi liberado pelo Seu Instalador na integração.");
    }
    return (payload ?? {}) as T;
  }
  throw new Error("Falha na comunicação com o Seu Instalador.");
}

/** Técnicos do Seu Instalador (nomes), para o conector do Claude achar o técnico falado. */
export async function tecnicosDoSeuInstalador(userName: string, search?: string): Promise<string[]> {
  const r = await callApi<any>({ path: "/technicians", query: { search }, userName });
  const lista: any[] = Array.isArray(r) ? r : (["data", "items", "results", "technicians"].map((k) => r?.[k]).find(Array.isArray) ?? []);
  return lista.map((t) => String(t?.name ?? t?.nome ?? t?.technicianName ?? t?.full_name ?? "").trim()).filter(Boolean);
}

/** Resposta crua da lista de técnicos do Seu Instalador (o RH lê id, nome e contatos). */
export async function tecnicosDoSeuInstaladorBruto(userName: string): Promise<any> {
  return callApi<any>({ path: "/technicians", userName });
}

/** Nome do usuário logado (a API do Seu Instalador registra quem pediu). */
export async function nomeUsuarioSeuInstalador(context: any): Promise<string> {
  return resolveUserName(context);
}

/** Grava a situação no estoque da base do Seu Instalador (mesma chamada da tela; usada também pelo conector). */
export async function statusEstoqueNoSeuInstalador(series: string[], status: string, observacao: string | null | undefined, userName: string) {
  const resultados: { serie: string; ok: boolean; motivo?: string }[] = [];
  for (const serie of series) {
    try {
      const r = await callApi<any>({
        path: "/stock/status",
        method: "POST",
        body: { equipment: serie, status, ...(observacao ? { note: observacao } : {}) },
        userName,
      });
      resultados.push({ serie, ok: !!r?.updated, motivo: r?.updated ? undefined : r?.reason });
    } catch (e: any) {
      resultados.push({ serie, ok: false, motivo: e?.message ?? "erro" });
    }
  }
  return resultados;
}

/** Leitura na API do Seu Instalador fora de uma requisição de usuário (rotinas). */
export async function lerSeuInstalador<T = any>(path: string): Promise<T> {
  return await callApi<T>({ path, userName: "Gestão Online (rotina)" });
}

async function resolveUserName(context: any): Promise<string> {
  if (!context?.supabase) throw new Error("Sessão inválida. Faça login novamente.");
  const { data } = await context.supabase
    .from("profiles")
    .select("name")
    .eq("user_id", context.userId)
    .maybeSingle();
  const name = (data as any)?.name;
  if (!name) throw new Error("Seu perfil está sem nome cadastrado. Peça ao administrador para preencher.");
  return name as string;
}

/**
 * OS aberta a partir de uma conversa do WhatsApp do próprio Seu Instalador (Central de Agendamento):
 * o cliente é do Seu Instalador, então não passa pelo termo técnico da Online. Confere no servidor
 * que a conversa existe, é visível ao usuário e é de um canal do Seu Instalador.
 */
async function conversaDoSeuInstalador(context: any, chatId?: string): Promise<boolean> {
  if (!chatId) return false;
  const { data: chat } = await context.supabase.from("zapi_chats").select("channel_id").eq("id", chatId).maybeSingle();
  if (!chat?.channel_id) return false;
  const { data: canais } = await context.supabase.rpc("list_channel_empresas");
  const canal = ((canais || []) as any[]).find((c) => c.id === chat.channel_id);
  return /instalador/i.test(String(canal?.empresa || ""));
}

async function liberarAgendamento(context: any, termId?: string, conversaSeuInstaladorId?: string) {
  if (!termId && (await conversaDoSeuInstalador(context, conversaSeuInstaladorId))) return;
  const { assertSchedulingAllowed } = await import("./technical-terms.functions");
  await assertSchedulingAllowed(context, termId);
}

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const consultarTimeline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ date: z.string().regex(dateRegex) }).parse(input))
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    return await callApi<any>({ path: "/timeline", query: { date: data.date }, userName });
  });

export const listarAtividades = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        scheduledFrom: z.string().regex(dateRegex).optional(),
        scheduledTo: z.string().regex(dateRegex).optional(),
        createdFrom: z.string().regex(dateRegex).optional(),
        createdTo: z.string().regex(dateRegex).optional(),
        clientId: z.string().optional(),
        technicianId: z.string().optional(),
        status: z.string().optional(),
        search: z.string().optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(50),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    return await callApi<any>({ path: "/activities", query: data as any, userName });
  });

export const buscarClientes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ search: z.string().min(3) }).parse(input))
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    return await callApi<any>({ path: "/clients", query: { search: data.search }, userName });
  });

export const tiposDeServicoDoCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    return await callApi<any>({
      path: `/clients/${encodeURIComponent(data.clientId)}/service-types`,
      userName,
    });
  });

export const listarTecnicos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ search: z.string().optional() }).parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    return await callApi<any>({ path: "/technicians", query: { search: data.search }, userName });
  });

export const historicoOS = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orderId: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    return await callApi<any>({
      path: `/orders/${encodeURIComponent(data.orderId)}/history`,
      userName,
    });
  });

export const historicoCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string().min(1),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(50),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    return await callApi<any>({
      path: `/clients/${encodeURIComponent(data.clientId)}/history`,
      query: { page: data.page, pageSize: data.pageSize },
      userName,
    });
  });

export const criarAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        idempotencyKey: z.string().uuid(),
        clientId: z.string().min(1),
        technicianId: z.string().min(1),
        serviceTypeId: z.string().min(1),
        scheduledAt: z.string().min(1),
        durationMinutes: z.number().int().min(15).max(24 * 60),
        identifier: z.string().optional(),
        address: z.string().optional(),
        noAddress: z.boolean().default(false),
        description: z.string().optional(),
        contactName: z.string().max(200).optional(),
        contactPhone: z.string().max(30).optional(),
        notifyContact: z.boolean().optional(),
        technicalTermId: z.string().uuid().optional(),
        conversaSeuInstaladorId: z.string().uuid().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { markTermScheduled } = await import("./technical-terms.functions");
    await liberarAgendamento(context, data.technicalTermId, data.conversaSeuInstaladorId);
    const userName = await resolveUserName(context);
    const { idempotencyKey, technicalTermId, conversaSeuInstaladorId: _conv, ...body } = data;
    if (technicalTermId) {
      const { protocolPrefixForTerm } = await import("./technical-terms.functions");
      const { ensureProtocolPrefix } = await import("./technical-service-cycle");
      const prefix = await protocolPrefixForTerm(technicalTermId);
      if (prefix) (body as any).description = ensureProtocolPrefix((body as any).description, prefix);
    }
    const res = await callApi<any>({
      path: "/appointments",
      method: "POST",
      body,
      idempotencyKey,
      userName,
    });
    if (technicalTermId) await markTermScheduled(technicalTermId, context.userId, "agendamento", res, data.scheduledAt);
    return res;
  });

// ---------- Ações em OS ----------

const idem = z.string().uuid().optional();
const idStr = z.string().min(1).max(100);

function mutationDef<S extends z.ZodTypeAny>(
  schema: S,
  build: (d: z.infer<S>) => { path: string; method: "POST" | "PATCH" | "DELETE"; body?: unknown },
  opts: { managerOnly?: boolean } = {},
) {
  return {
    validate: (input: unknown) => schema.parse(input) as z.infer<S>,
    handle: async ({ data, context }: { data: z.infer<S>; context: any }) => {
      if (opts.managerOnly) await requireManager(context);
      const userName = await resolveUserName(context);
      const { path, method, body } = build(data as any);
      return await callApi<any>({
        path,
        method,
        body,
        idempotencyKey: (data as any).idempotencyKey,
        userName,
      });
    },
  };
}

async function requireManager(context: any) {
  const { data } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
  const roles = ((data as any[]) || []).map((r) => r.role);
  if (!roles.includes("admin") && !roles.includes("gestor")) {
    throw new Error("Apenas Admin ou Gestor podem realizar esta ação.");
  }
}

function queryDef<S extends z.ZodTypeAny>(schema: S, build: (d: z.infer<S>) => { path: string; query?: any }) {
  return {
    validate: (input: unknown) => schema.parse(input ?? {}) as z.infer<S>,
    handle: async ({ data, context }: { data: z.infer<S>; context: any }) => {
      const userName = await resolveUserName(context);
      const { path, query: q } = build(data as any);
      return await callApi<any>({ path, query: q, userName });
    },
  };
}

const enc = encodeURIComponent;

const _obterOS = queryDef(z.object({ orderId: idStr }), (d) => ({ path: `/orders/${enc(d.orderId)}` }));
export const obterOS = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_obterOS.validate)
  .handler(_obterOS.handle as any);

const orderPatch = z.object({
  idempotencyKey: idem,
  orderId: idStr,
  technicianId: z.string().optional(),
  serviceTypeId: z.string().optional(),
  scheduledAt: z.string().optional(),
  durationMinutes: z.number().int().min(15).max(1440).optional(),
  identifier: z.string().max(100).optional(),
  address: z.string().max(500).optional(),
  noAddress: z.boolean().optional(),
  description: z.string().max(5000).optional(),
});
const _atualizarOS = mutationDef(
  orderPatch,
  ({ orderId, idempotencyKey, ...body }) => ({ path: `/orders/${enc(orderId)}`, method: "PATCH", body }),
  { managerOnly: true },
);
export const atualizarOS = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_atualizarOS.validate)
  .handler(_atualizarOS.handle as any);
const _excluirOS = mutationDef(
  z.object({ idempotencyKey: idem, orderId: idStr }),
  (d) => ({ path: `/orders/${enc(d.orderId)}`, method: "DELETE" }),
  { managerOnly: true },
);
export const excluirOS = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_excluirOS.validate)
  .handler(_excluirOS.handle as any);
const _reagendarOS = mutationDef(
  z.object({
    idempotencyKey: idem,
    orderId: idStr,
    scheduledAt: z.string().min(1),
    technicianId: z.string().optional(),
    durationMinutes: z.number().int().min(15).max(1440).optional(),
    reason: z.string().max(1000).optional(),
  }),
  ({ orderId, idempotencyKey, ...body }) => ({ path: `/orders/${enc(orderId)}/reschedule`, method: "POST", body }),
);
export const reagendarOS = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_reagendarOS.validate)
  .handler(_reagendarOS.handle as any);
const _clonarOS = mutationDef(
  z.object({ idempotencyKey: idem, orderId: idStr, scheduledAt: z.string().optional(), technicianId: z.string().optional() }),
  ({ orderId, idempotencyKey, ...body }) => ({ path: `/orders/${enc(orderId)}/clone`, method: "POST", body }),
);
export const clonarOS = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_clonarOS.validate)
  .handler(_clonarOS.handle as any);
const _alterarStatusOS = mutationDef(
  z.object({ idempotencyKey: idem, orderId: idStr, status: z.string().min(1), reason: z.string().max(1000).optional() }),
  ({ orderId, idempotencyKey, ...body }) => ({ path: `/orders/${enc(orderId)}/status`, method: "POST", body }),
  { managerOnly: true },
);
export const alterarStatusOS = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_alterarStatusOS.validate)
  .handler(_alterarStatusOS.handle as any);

// Compatibilidade com telas existentes
const _atualizarAgendamento = mutationDef(
  orderPatch.omit({ orderId: true }).extend({ appointmentId: idStr }),
  ({ appointmentId, idempotencyKey, ...body }) => ({ path: `/orders/${enc(appointmentId)}`, method: "PATCH", body }),
  { managerOnly: true },
);
export const atualizarAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_atualizarAgendamento.validate)
  .handler(_atualizarAgendamento.handle as any);
const _alterarStatusAgendamento = mutationDef(
  z.object({ idempotencyKey: idem, appointmentId: idStr, status: z.string().min(1), reason: z.string().optional() }),
  ({ appointmentId, idempotencyKey, ...body }) => ({ path: `/orders/${enc(appointmentId)}/status`, method: "POST", body }),
  { managerOnly: true },
);
export const alterarStatusAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_alterarStatusAgendamento.validate)
  .handler(_alterarStatusAgendamento.handle as any);

// ---------- Técnicos terceiros ----------

export const listarTecnicosTerceiros = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ search: z.string().optional() }).parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    return await callApi<any>({ path: "/third-party-technicians", query: { search: data.search }, userName });
  });

const thirdPartySchema = z.object({
  idempotencyKey: z.string().min(8),
  clientId: z.string().min(1),
  thirdPartyTechnicianId: z.string().min(1),
  serviceTypeId: z.string().min(1),
  scheduledAt: z.string().min(1),
  durationMinutes: z.number().int().min(15).max(1440),
  identifier: z.string().max(100).optional(),
  address: z.string().max(500).optional(),
  noAddress: z.boolean().optional(),
  description: z.string().max(5000).optional(),
  contactName: z.string().max(200).optional(),
  contactPhone: z.string().max(30).optional(),
  notifyContact: z.boolean().optional(),
  technicalTermId: z.string().uuid().optional(),
  conversaSeuInstaladorId: z.string().uuid().optional(),
});
export const criarAgendamentoTerceiro = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => thirdPartySchema.parse(input))
  .handler(async ({ data, context }) => {
    const { markTermScheduled } = await import("./technical-terms.functions");
    await liberarAgendamento(context, data.technicalTermId, data.conversaSeuInstaladorId);
    const userName = await resolveUserName(context);
    const { idempotencyKey, technicalTermId, conversaSeuInstaladorId: _conv, ...body } = data;
    if (technicalTermId) {
      const { protocolPrefixForTerm } = await import("./technical-terms.functions");
      const { ensureProtocolPrefix } = await import("./technical-service-cycle");
      const prefix = await protocolPrefixForTerm(technicalTermId);
      if (prefix) (body as any).description = ensureProtocolPrefix((body as any).description, prefix);
    }
    const res = await callApi<any>({ path: "/third-party-appointments", method: "POST", body, idempotencyKey, userName });
    if (technicalTermId) await markTermScheduled(technicalTermId, context.userId, "terceiro", res);
    return res;
  });
const _renovarLinkTerceiro = mutationDef(
  z.object({ idempotencyKey: idem, orderId: idStr }),
  (d) => ({ path: `/orders/${enc(d.orderId)}/third-party-link`, method: "POST", body: {} }),
);
export const renovarLinkTerceiro = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_renovarLinkTerceiro.validate)
  .handler(_renovarLinkTerceiro.handle as any);
const _revogarLinkTerceiro = mutationDef(
  z.object({ idempotencyKey: idem, orderId: idStr }),
  (d) => ({ path: `/orders/${enc(d.orderId)}/third-party-link/revoke`, method: "POST", body: {} }),
);
export const revogarLinkTerceiro = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_revogarLinkTerceiro.validate)
  .handler(_revogarLinkTerceiro.handle as any);

// ---------- Solicitações ----------

const dateOpt = z.string().regex(dateRegex).optional();
const _listarSolicitacoes = queryDef(
  z.object({
    status: z.string().optional(),
    clientId: z.string().optional(),
    serviceTypeId: z.string().optional(),
    desiredFrom: dateOpt,
    desiredTo: dateOpt,
    search: z.string().max(200).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(50),
  }),
  (d) => ({ path: "/requests", query: d }),
);
export const listarSolicitacoes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_listarSolicitacoes.validate)
  .handler(_listarSolicitacoes.handle as any);
/**
 * Todas as solicitações da Online Rastreamento no Seu Instalador (todas as páginas). A lista da API vem por data
 * desejada, da mais antiga; uma página só (100) deixava as recentes de fora.
 */
export const listarSolicitacoesOnline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ status: z.enum(["pendente", "aprovada", "rejeitada", "cancelada"]).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    const { CLIENTE_SI_PADRAO, escolherClienteSi } = await import("./solicitacao-si");
    const lista = (x: any): any[] => (Array.isArray(x) ? x : Array.isArray(x?.data) ? x.data : Array.isArray(x?.items) ? x.items : []);
    const clientes = lista(await callApi<any>({ path: "/clients", query: { search: CLIENTE_SI_PADRAO }, userName }));
    const cli: any = escolherClienteSi(clientes, CLIENTE_SI_PADRAO, (c: any) => String(c?.name ?? c?.nome ?? ""));
    const todas: any[] = [];
    for (let page = 1; page <= 30; page++) {
      const r: any = await callApi<any>({
        path: "/requests",
        query: { page, pageSize: 100, ...(cli?.id ? { clientId: String(cli.id) } : {}), ...(data.status ? { status: data.status } : {}) },
        userName,
      });
      const itens = lista(r);
      todas.push(...itens);
      const total = Number(r?.pagination?.total ?? r?.meta?.total ?? 0);
      if (itens.length < 100 || (total && todas.length >= total)) break;
    }
    return { data: todas, clienteId: cli?.id ? String(cli.id) : null, clienteNome: cli ? String(cli.name ?? cli.nome ?? "") : null };
  });

const _obterSolicitacao = queryDef(z.object({ requestId: idStr }), (d) => ({ path: `/requests/${enc(d.requestId)}` }));
export const obterSolicitacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_obterSolicitacao.validate)
  .handler(_obterSolicitacao.handle as any);
const _disponibilidadeSolicitacoes = queryDef(z.object({ date: z.string().regex(dateRegex) }), (d) => ({
  path: "/requests/availability",
  query: { date: d.date },
}));
export const disponibilidadeSolicitacoes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_disponibilidadeSolicitacoes.validate)
  .handler(_disponibilidadeSolicitacoes.handle as any);

const requestBody = z.object({
  clientId: idStr,
  serviceTypeId: idStr,
  desiredAt: z.string().min(1),
  durationMinutes: z.number().int().min(15).max(1440),
  address: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  contactName: z.string().min(1).max(200),
  contactEmail: z.string().email().max(255).optional(),
  contactPhone: z.string().min(8).max(30),
  notifyContact: z.boolean().optional(),
  identifier: z.string().max(100).optional(),
});
// Abrir solicitação exige termo técnico aceito (atendentes); gestores podem sem termo.
export const criarSolicitacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    requestBody.extend({ idempotencyKey: idem, technicalTermId: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { assertSchedulingAllowed, markTermScheduled } = await import("./technical-terms.functions");
    await assertSchedulingAllowed(context, data.technicalTermId);
    const userName = await resolveUserName(context);
    const { idempotencyKey, technicalTermId, ...body } = data;
    if (technicalTermId) {
      const { protocolPrefixForTerm } = await import("./technical-terms.functions");
      const { ensureProtocolPrefix } = await import("./technical-service-cycle");
      const prefix = await protocolPrefixForTerm(technicalTermId);
      if (prefix) (body as any).description = ensureProtocolPrefix((body as any).description, prefix);
    }
    const res = await callApi<any>({ path: "/requests", method: "POST", body, idempotencyKey, userName });
    if (technicalTermId) await markTermScheduled(technicalTermId, context.userId, "solicitacao", res, (body as any).desiredAt);
    return res;
  });
const _atualizarSolicitacao = mutationDef(
  requestBody.extend({ idempotencyKey: idem, requestId: idStr }),
  ({ idempotencyKey, requestId, ...body }) => ({ path: `/requests/${enc(requestId)}`, method: "PATCH", body }),
);
export const atualizarSolicitacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_atualizarSolicitacao.validate)
  .handler(_atualizarSolicitacao.handle as any);
const _comentarSolicitacao = mutationDef(
  z.object({ idempotencyKey: idem, requestId: idStr, content: z.string().trim().min(1).max(2000) }),
  (d) => ({ path: `/requests/${enc(d.requestId)}/comments`, method: "POST", body: { content: d.content } }),
);
export const comentarSolicitacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_comentarSolicitacao.validate)
  .handler(_comentarSolicitacao.handle as any);
const _aprovarSolicitacao = mutationDef(
  z.object({ idempotencyKey: idem, requestId: idStr, technicianId: idStr, scheduledAt: z.string().min(1) }),
  (d) => ({
    path: `/requests/${enc(d.requestId)}/approve`,
    method: "POST",
    body: { technicianId: d.technicianId, scheduledAt: d.scheduledAt },
  }),
);
export const aprovarSolicitacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_aprovarSolicitacao.validate)
  .handler(_aprovarSolicitacao.handle as any);
const _recusarSolicitacao = mutationDef(
  z.object({ idempotencyKey: idem, requestId: idStr, reason: z.string().trim().min(1).max(1000) }),
  (d) => ({ path: `/requests/${enc(d.requestId)}/reject`, method: "POST", body: { reason: d.reason } }),
);
export const recusarSolicitacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_recusarSolicitacao.validate)
  .handler(_recusarSolicitacao.handle as any);
const _cancelarSolicitacao = mutationDef(
  z.object({ idempotencyKey: idem, requestId: idStr, reason: z.string().max(1000).optional() }),
  (d) => ({ path: `/requests/${enc(d.requestId)}/cancel`, method: "POST", body: { reason: d.reason } }),
);
export const cancelarSolicitacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_cancelarSolicitacao.validate)
  .handler(_cancelarSolicitacao.handle as any);
const _recriarSolicitacao = mutationDef(
  z.object({ idempotencyKey: idem, requestId: idStr, desiredAt: z.string().min(1), note: z.string().trim().min(1).max(1000) }),
  (d) => ({
    path: `/requests/${enc(d.requestId)}/recreate`,
    method: "POST",
    body: { desiredAt: d.desiredAt, note: d.note },
  }),
);
export const recriarSolicitacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_recriarSolicitacao.validate)
  .handler(_recriarSolicitacao.handle as any);

// ---------- Direcionamento regional ----------

const _listarDirecionamentos = queryDef(
  z.object({
    status: z.string().optional(),
    search: z.string().max(200).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(50),
  }),
  (d) => ({ path: "/routing-requests", query: d }),
);
export const listarDirecionamentos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_listarDirecionamentos.validate)
  .handler(_listarDirecionamentos.handle as any);
const _obterDirecionamento = queryDef(z.object({ routingId: idStr }), (d) => ({
  path: `/routing-requests/${enc(d.routingId)}`,
}));
export const obterDirecionamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_obterDirecionamento.validate)
  .handler(_obterDirecionamento.handle as any);
const _criarDirecionamento = mutationDef(
  z.object({
    idempotencyKey: idem,
    clientId: idStr,
    serviceTypeId: idStr,
    identifier: z.string().max(100).optional(),
    description: z.string().max(5000).optional(),
    address: z.string().min(1).max(500),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    serviceDate: z.string().regex(dateRegex),
    scheduleType: z.enum(["exato", "janela"]),
    windowStart: z.string().regex(/^\d{2}:\d{2}$/),
    windowEnd: z.string().regex(/^\d{2}:\d{2}$/),
    durationMinutes: z.number().int().min(15).max(1440),
    priority: z.enum(["normal", "alta", "urgente"]),
    contactName: z.string().max(200).optional(),
    contactPhone: z.string().max(30).optional(),
  }),
  ({ idempotencyKey, ...body }) => ({ path: "/routing-requests", method: "POST", body }),
);
export const criarDirecionamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_criarDirecionamento.validate)
  .handler(async (args: any) => {
    // Direcionamento não carrega termo: só admin/gestor (contingência).
    const { assertSchedulingAllowed } = await import("./technical-terms.functions");
    await assertSchedulingAllowed(args.context, null);
    return (_criarDirecionamento.handle as any)(args);
  });
const _analisarDirecionamento = mutationDef(
  z.object({ idempotencyKey: idem, routingId: idStr }),
  (d) => ({ path: `/routing-requests/${enc(d.routingId)}/analyze`, method: "POST", body: {} }),
);
export const analisarDirecionamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_analisarDirecionamento.validate)
  .handler(_analisarDirecionamento.handle as any);
const _confirmarDirecionamento = mutationDef(
  z.object({
    idempotencyKey: idem,
    routingId: idStr,
    technicianId: idStr,
    scheduledAt: z.string().min(1),
    justification: z.string().max(1000).optional(),
  }),
  ({ idempotencyKey, routingId, ...body }) => ({
    path: `/routing-requests/${enc(routingId)}/confirm`,
    method: "POST",
    body,
  }),
);
export const confirmarDirecionamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(_confirmarDirecionamento.validate)
  .handler(_confirmarDirecionamento.handle as any);

/**
 * Central de Agendamento: conversa do WhatsApp do Seu Instalador finalizada no Gestão é finalizada
 * (arquivada) também no chat do sistema do Seu Instalador. O contato gravado na finalização vai junto.
 */
export const finalizarConversaNoSeuInstalador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ chatId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    const { data: chat } = await (context as any).supabase
      .from("zapi_chats")
      .select("phone, contact_name, contato_referencia")
      .eq("id", data.chatId)
      .maybeSingle();
    if (!chat?.phone) throw new Error("Conversa não encontrada.");
    const phone = String(chat.phone);
    const isGroup = /@g\.us$/.test(phone) || /-$/.test(phone) || phone.replace(/\D/g, "").length >= 15;
    const nome = String(chat.contact_name || "").split("|")[0].trim();
    const referencia = String(chat.contato_referencia || "").trim();
    return await callApi<any>({
      path: "/chat/finalize",
      method: "POST",
      body: {
        phone,
        isGroup,
        ...(!isGroup && referencia && nome.length >= 2 ? { contactName: nome.slice(0, 120), reference: referencia.slice(0, 200) } : {}),
      },
      userName,
    });
  });

/**
 * Estoque › Disponibilidade Física: busca no Seu Instalador as devoluções de equipamento para a base
 * (técnico entregou na base, com a observação do campo) e coloca o equipamento em "Entregue na base".
 * Depois o laboratório passa para "Em manutenção" (revisão obrigatória) antes de liberar.
 */
export const sincronizarDevolucoesSeuInstalador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const userName = await resolveUserName(context);
    const sb = (context as any).supabase;
    const desde = new Date(Date.now() - 45 * 86_400_000).toISOString();
    const lista = await callApi<any[]>({ path: "/stock/returns", query: { since: desde }, userName });
    // Só entra o que a base já aceitou (devolução recebida no Seu Instalador).
    const devolucoes = (Array.isArray(lista) ? lista : []).filter((d) => d?.equipment && d?.status === "received");
    if (!devolucoes.length) return { recebidas: 0, novas: 0, ambiguas: [], semCorrespondencia: [] };

    // No Seu Instalador o técnico costuma cadastrar só o final do número (ex.: 034415). Aqui o oficial é o
    // completo, então acha o completo pelo final e nunca grava o número cortado nem escolhe quando repete.
    const nomesSi = [...new Set(devolucoes.map((d) => String(d.equipment).trim()))];
    const finais = [...new Set(nomesSi.map(finalParaBusca).filter((f) => f.length >= MIN_FINAL))];
    const conhecidas = new Set<string>(nomesSi);
    for (let i = 0; i < finais.length; i += 20) {
      const grupo = finais.slice(i, i + 20).map((f) => f.replace(/[\\%_,()]/g, ""));
      const filtroDisp = grupo.map((f) => `serie.ilike.%${f}`).join(",");
      const filtroGs = grupo.map((f) => `equipamento.ilike.%${f}`).join(",");
      const [disp, gs] = await Promise.all([
        sb.from("estoque_disponibilidade").select("serie").or(filtroDisp).limit(500),
        sb.from("gsystem_equipamentos").select("equipamento").or(filtroGs).limit(500),
      ]);
      for (const r of (disp.data || []) as any[]) if (r.serie) conhecidas.add(String(r.serie).trim());
      for (const r of (gs.data || []) as any[]) if (r.equipamento) conhecidas.add(String(r.equipamento).trim());
    }
    const listaConhecidas = [...conhecidas];
    const resolvida = new Map(nomesSi.map((n) => [n, resolverSerie(n, listaConhecidas)]));
    const ambiguas: { equipamento: string; opcoes: string[] }[] = [];
    const semCorrespondencia: string[] = [];
    for (const [nome, r] of resolvida) {
      if (r.tipo === "ambiguo") ambiguas.push({ equipamento: nome, opcoes: r.series.slice(0, 10) });
      else if (r.tipo === "nenhum") semCorrespondencia.push(nome);
    }

    const series = [...new Set([...resolvida.values()].flatMap((r) => ("serie" in r ? [r.serie] : [])))];
    const { data: atuais } = series.length
      ? await sb.from("estoque_disponibilidade").select("serie, situacao, situacao_desde, si_transacao_id, modelo").in("serie", series)
      : { data: [] };
    const porSerie = new Map<string, any>(((atuais || []) as any[]).map((r) => [r.serie, r]));
    let novas = 0;
    for (const d of devolucoes) {
      const r = resolvida.get(String(d.equipment).trim());
      if (!r || !("serie" in r)) continue; // final repetido ou sem número completo: fica para conferir na tela
      const serie = r.serie;
      const atual = porSerie.get(serie);
      if (atual?.si_transacao_id === d.id) continue; // já registrada
      if (atual && new Date(atual.situacao_desde).getTime() > new Date(d.createdAt).getTime()) continue; // mudou depois da devolução
      if (atual && ["entregue_base", "em_manutencao"].includes(atual.situacao) && atual.si_transacao_id) continue;
      const linha = {
        serie,
        modelo: atual?.modelo ?? d.model ?? null,
        situacao: "entregue_base",
        origem: "seu_instalador",
        si_transacao_id: d.id,
        tecnico_nome: d.technician ?? null,
        cliente_nome: d.client ?? null,
        observacao: d.observation ?? null,
        chamado_id: null,
        liberacao_item_id: null,
        updated_at: new Date().toISOString(),
      };
      const { error } = await sb.from("estoque_disponibilidade").upsert(linha, { onConflict: "serie" });
      if (error) throw new Error(error.message);
      porSerie.set(serie, { ...linha, situacao_desde: new Date().toISOString() });
      novas++;
    }
    return { recebidas: devolucoes.length, novas, ambiguas, semCorrespondencia };
  });


/**
 * Disponibilidade Física → Seu Instalador: grava a situação do equipamento no estoque de lá
 * ("Status de estoque" com o mesmo nome: Em manutenção, Disponível, Reservado, Descarte).
 * Só altera equipamento que está na base; com técnico ou em transferência fica como está.
 */
export const atualizarStatusNoSeuInstalador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ series: z.array(z.string().trim().min(3).max(80)).min(1).max(50), status: z.string().trim().min(2).max(60), observacao: z.string().max(500).optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const userName = await resolveUserName(context);
    const resultados = await statusEstoqueNoSeuInstalador(data.series, data.status, data.observacao, userName);
    return { resultados };
  });
