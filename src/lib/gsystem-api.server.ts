/**
 * GSystem Management API Client (api.gsystem.com.br)
 * Server-only — handles JWT authentication and API calls
 */

import { credenciaisGsystem, explicarErroAuth, mascararLogin } from "@/lib/gsystem-credenciais";

const GSYSTEM_API_BASE = "https://api.gsystem.com.br/api";

let cachedToken: string | null = null;
let tokenExpiry = 0;

/**
 * fetch com timeout via AbortController. Sem isso, uma requisição travada
 * fica pendurada e o fetch acaba rejeitando com o erro genérico
 * "NetworkError when attempting to fetch resource", sem contexto.
 * Aqui convertemos timeout e falha de rede em mensagens claras.
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 30000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error(`Tempo esgotado ao conectar no GSystem (mais de ${Math.round(timeoutMs / 1000)}s sem resposta)`);
    }
    throw new Error(`Falha de rede ao conectar no GSystem: ${String(err?.message || err)}`);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Autenticação conforme docs.gsystem.com.br:
 *  - GSYSTEM_API_KEY → cabeçalho X-API-KEY (sem login).
 *  - Senão POST /Auth { CNPJ, Login, PasswordHash } e Bearer com JWT.Token (validade em JWT.Expiration).
 */
async function authenticate(): Promise<string> {
  const now = Date.now();
  if (cachedToken && now < tokenExpiry) return cachedToken;

  const c = credenciaisGsystem(process.env);
  if (c.tipo === "faltando") throw new Error(`Credenciais do GSystem não configuradas (${c.falta.join(", ")})`);
  if (c.tipo === "chave") throw new Error("authenticate() não se aplica com chave de API");

  const res = await fetchWithTimeout(`${GSYSTEM_API_BASE}/Auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ CNPJ: c.cnpj, Login: c.login, PasswordHash: c.passwordHash }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(explicarErroAuth(res.status, text, c));

  let data: any;
  try { data = JSON.parse(text); } catch { data = text; }
  const token =
    (typeof data?.JWT === "string" ? data.JWT : data?.JWT?.Token) ??
    data?.Token ?? data?.token ?? (typeof data === "string" ? data.replace(/^["']|["']$/g, "") : null);
  if (!token || String(token).length < 10) {
    if (data?.SessionId || data?.Step) throw new Error("O G-System pediu a confirmação por e-mail (2 etapas). Para integração use PasswordHash correto ou uma chave de API (GSYSTEM_API_KEY).");
    throw new Error(`Formato de token inesperado do GSystem. Chaves: ${data && typeof data === "object" ? Object.keys(data).join(", ") : typeof data}`);
  }
  const exp = Date.parse(data?.JWT?.Expiration ?? "");
  cachedToken = String(token).trim();
  // Renova 5 min antes de vencer; sem data, 55 min.
  tokenExpiry = Number.isFinite(exp) ? Math.max(now + 60_000, exp - 5 * 60_000) : now + 55 * 60_000;
  return cachedToken;
}

/** Cabeçalhos de autenticação: chave de API, se houver; senão o token. */
async function cabecalhosAuth(): Promise<Record<string, string>> {
  const c = credenciaisGsystem(process.env);
  if (c.tipo === "chave") return { "X-API-KEY": c.apiKey };
  return { Authorization: `Bearer ${await authenticate()}` };
}

/** Faz a chamada; em 401 renova o token uma vez; em 429/503 espera o Retry-After (até 10 s) uma vez. */
async function chamarGsystem(url: string, init: RequestInit): Promise<Response> {
  let res = await fetchWithTimeout(url, { ...init, headers: { ...(init.headers as any), ...(await cabecalhosAuth()) } });
  if (res.status === 401 && credenciaisGsystem(process.env).tipo === "login") {
    clearGsystemToken();
    res = await fetchWithTimeout(url, { ...init, headers: { ...(init.headers as any), ...(await cabecalhosAuth()) } });
  }
  if (res.status === 429 || res.status === 503) {
    const espera = Math.min(10, Math.max(1, Number(res.headers.get("retry-after")) || 2));
    await new Promise((r) => setTimeout(r, espera * 1000));
    res = await fetchWithTimeout(url, { ...init, headers: { ...(init.headers as any), ...(await cabecalhosAuth()) } });
  }
  return res;
}

/** Testa a autenticação (botão em Configurações): diz o modo e o resultado, sem expor segredo. */
export async function testarAutenticacaoGsystem(): Promise<{ ok: boolean; modo: string; mensagem: string }> {
  const c = credenciaisGsystem(process.env);
  if (c.tipo === "faltando") return { ok: false, modo: "nenhum", mensagem: `Faltam os segredos: ${c.falta.join(", ")}.` };
  try {
    clearGsystemToken();
    const res = await chamarGsystem(`${GSYSTEM_API_BASE}/equipamentos?Limit=1`, { method: "GET", headers: { "Content-Type": "application/json" } });
    const modo = c.tipo === "chave" ? "chave de API (X-API-KEY)" : `login ${mascararLogin(c.login)}`;
    if (res.ok) return { ok: true, modo, mensagem: `Conectado ao G-System por ${modo}.` };
    const t = (await res.text().catch(() => "")).slice(0, 200);
    if (res.status === 403) return { ok: false, modo, mensagem: `Conectado, mas o usuário não tem a permissão Equipamentos_Equipamentos_Leitura no G-System.` };
    return { ok: false, modo, mensagem: `G-System respondeu ${res.status}: ${t}` };
  } catch (e: any) {
    return { ok: false, modo: c.tipo, mensagem: String(e?.message ?? e) };
  }
}

/**
 * Make an authenticated request to the GSystem Management API
 */
export async function gsystemApiFetch(
  endpoint: string,
  method = "GET",
  body?: unknown
): Promise<any> {
  if (method.toUpperCase() !== "GET") {
    const { modoTesteAtivo, registrarPrevia, resumoCorpo, ModoTesteBloqueado } = await import("@/lib/modo-teste.server");
    if (modoTesteAtivo()) {
      await registrarPrevia({ canal: "gsystem", destino: endpoint, resumo: `GSystem ${method.toUpperCase()} ${endpoint}`, conteudo: resumoCorpo(body), bloqueado: true });
      throw new ModoTesteBloqueado(`a gravação no GSystem (${method.toUpperCase()} ${endpoint})`);
    }
  }
  const url = `${GSYSTEM_API_BASE}${endpoint}`;
  const res = await chamarGsystem(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return { success: true };
  }

  const text = await res.text();
  if (!text) return { success: true };

  try {
    const data = JSON.parse(text);
    if (!res.ok) {
      const detail =
        data?.message || data?.Message || data?.error || data?.Error ||
        data?.detail || data?.Detail || data?.errors || data?.Errors;
      const detailStr = typeof detail === "string" ? detail : JSON.stringify(detail || data);
      console.error(`[GSystem API] ${method} ${endpoint} => ${res.status}`, detailStr.substring(0, 1000));
      throw new Error(`GSystem API error [${res.status}]: ${detailStr}`);
    }
    return data;
  } catch (err) {
    if (err instanceof SyntaxError) {
      if (!res.ok) {
        console.error(`[GSystem API] ${method} ${endpoint} => ${res.status}`, text.substring(0, 1000));
        throw new Error(`GSystem API error [${res.status}]: ${text}`);
      }
      return text;
    }
    throw err;
  }
}

/**
 * Clear the cached token (useful if we get 401 errors)
 */
/** GET bruto para diagnóstico: devolve o status HTTP e um trecho da resposta, sem interpretar. */
export async function gsystemRawGet(endpoint: string): Promise<{ status: number; body: string }> {
  const res = await chamarGsystem(`${GSYSTEM_API_BASE}${endpoint}`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });
  const text = await res.text().catch(() => "");
  return { status: res.status, body: text.slice(0, 400) };
}

export function clearGsystemToken() {
  cachedToken = null;
  tokenExpiry = 0;
}

/**
 * Fetch every page of a cursor-paginated GSystem list endpoint.
 * The API returns { Items: [...], Pagination: { NextCursor, HasMore } } and
 * caps each page at 200 items, so we must follow the cursor to get everything.
 */
export async function gsystemFetchAllPages(
  basePath: string,
  { limit = 200, maxPages = 100 }: { limit?: number; maxPages?: number } = {}
): Promise<any[]> {
  const all: any[] = [];
  let cursor: string | null = null;
  const sep = basePath.includes("?") ? "&" : "?";

  for (let page = 0; page < maxPages; page++) {
    const url = `${basePath}${sep}Limit=${limit}${cursor ? `&Cursor=${encodeURIComponent(cursor)}` : ""}`;
    const data = await gsystemApiFetch(url, "GET");
    const items = unwrapGsystemList(data);
    all.push(...items);
    const pagination = data?.Pagination ?? data?.pagination;
    if (!pagination?.HasMore || !pagination?.NextCursor) break;
    cursor = String(pagination.NextCursor);
  }

  return all;
}

export async function listGSystemClientes(): Promise<any[]> {
  return gsystemFetchAllPages("/clientes");
}

function unwrapGsystemList(data: any): any[] {
  if (Array.isArray(data)) return data;
  for (const key of ["Items", "items", "Data", "data", "Dados", "dados", "Resultado", "resultado", "Results", "results"]) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  return [];
}

function pickGsystemKey(entity: any): string | null {
  if (!entity || typeof entity !== "object") return null;
  for (const key of ["Key", "key", "Id", "id", "ID", "Codigo", "codigo", "Código", "Code", "code"]) {
    const value = entity[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return null;
}

function normalizeSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(ltda|eireli|me|epp|s\.?a\.?)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getClientName(client: any) {
  return String(
    client?.Nome || client?.nome || client?.RazaoSocial || client?.razaoSocial ||
      client?.DisplayName || client?.displayName || client?.NomeFantasia || client?.nomeFantasia || ""
  );
}

function getColaboradorName(colaborador: any) {
  return String(
    colaborador?.Nome || colaborador?.nome || colaborador?.Name || colaborador?.name ||
      colaborador?.DisplayName || colaborador?.displayName || colaborador?.Descricao || colaborador?.descricao ||
      colaborador?.Usuario || colaborador?.usuario || colaborador?.Login || colaborador?.login || ""
  ).trim();
}

export async function listGSystemColaboradores(): Promise<Array<{ id: string; name: string; status?: string }>> {
  const endpoints = ["/colaboradores", "/Colaboradores", "/usuarios", "/Usuarios"];
  for (const ep of endpoints) {
    try {
      const data = await gsystemApiFetch(ep, "GET");
      const list = unwrapGsystemList(data);
      const colaboradores = list
        .map((item: any) => {
          const id = pickGsystemKey(item);
          const name = getColaboradorName(item) || (id ? `Colaborador ${id}` : "");
          const active = item?.Ativo ?? item?.ativo ?? item?.Ativado ?? item?.ativado ?? true;
          return id && active !== false ? { id: String(id), name, status: "ONLINE" } : null;
        })
        .filter(Boolean) as Array<{ id: string; name: string; status?: string }>;
      if (colaboradores.length > 0) return colaboradores;
    } catch (err) {
      console.log(`[GSystem] ${ep} colaboradores lookup failed:`, String(err).substring(0, 200));
    }
  }
  return [];
}

export async function findGSystemColaboradorKeyByName(name: string): Promise<string | null> {
  const target = normalizeSearchText(name || "");
  if (!target) return null;

  const colaboradores = await listGSystemColaboradores();
  const exact = colaboradores.find((c) => normalizeSearchText(c.name) === target);
  if (exact?.id) return exact.id;

  const partial = colaboradores.filter((c) => {
    const candidate = normalizeSearchText(c.name);
    return candidate && (candidate.includes(target) || target.includes(candidate));
  });
  return partial.length === 1 ? partial[0].id : null;
}

let cachedColaboradorKey: string | null = null;
let cachedColaboradorAt = 0;

/**
 * Resolve a default Colaborador Key from GSystem.
 * Tries multiple endpoints/shapes and picks the first active colaborador.
 * Cached for 30 minutes.
 */
export async function getDefaultColaboradorKey(): Promise<string | null> {
  const now = Date.now();
  if (cachedColaboradorKey && now - cachedColaboradorAt < 30 * 60 * 1000) {
    return cachedColaboradorKey;
  }

  const colaboradores = await listGSystemColaboradores();
  if (colaboradores.length > 0) {
    cachedColaboradorKey = colaboradores[0].id;
    cachedColaboradorAt = now;
    console.log("[GSystem] Default Colaborador resolved:", cachedColaboradorKey);
    return cachedColaboradorKey;
  }
  return null;
}

/**
 * Try to resolve a GSystem cliente Key for a local company.
 * Strategy:
 *   1. CNPJ exact match (/clientes/{cnpj})
 *   2. List /clientes and match by name (case-insensitive) or telefone (digits only)
 *   3. Create a basic cliente with the available data
 * Returns the cliente Key (string) or null if everything fails.
 */
export async function findOrCreateGSystemClientByCompany(params: {
  name: string;
  cnpj?: string | null;
  phone?: string | null;
}): Promise<string | null> {
  const cleanCnpj = (params.cnpj || "").replace(/\D/g, "");
  const cleanPhone = (params.phone || "").replace(/\D/g, "");
  const normalizedName = (params.name || "").trim();

  // 1) CNPJ exact match
  if (cleanCnpj) {
    try {
      const result = await gsystemApiFetch(`/clientes/${encodeURIComponent(cleanCnpj)}`, "GET");
      const key = Array.isArray(result) ? pickGsystemKey(result[0]) : pickGsystemKey(result);
      if (key) return String(key);
    } catch (err) {
      console.log("[GSystem] cliente by CNPJ not found:", String(err).substring(0, 200));
    }
  }

  // 2) Search by name / phone in the listing
  if (normalizedName || cleanPhone) {
    try {
      const arr = await listGSystemClientes();
      if (Array.isArray(arr)) {
        const lowerName = normalizeSearchText(normalizedName);
        const match = arr.find((c: any) => {
          const cName = normalizeSearchText(getClientName(c));
          const cDocument = String(c?.CpfCnpj || c?.cpfCnpj || c?.CNPJ || c?.cnpj || c?.CPF || c?.cpf || "").replace(/\D/g, "");
          const cPhone = String(c?.Telefone || c?.telefone || c?.Celular || c?.celular || c?.Fone || c?.fone || "").replace(/\D/g, "");
          if (cleanCnpj && cDocument && cDocument === cleanCnpj) return true;
          if (lowerName && cName && (cName === lowerName || cName.includes(lowerName) || lowerName.includes(cName))) return true;
          if (cleanPhone && cPhone && (cPhone === cleanPhone || cPhone.endsWith(cleanPhone) || cleanPhone.endsWith(cPhone))) return true;
          return false;
        });
        const key = pickGsystemKey(match);
        if (key) return String(key);
      }
    } catch (err) {
      console.log("[GSystem] cliente listing failed:", String(err).substring(0, 200));
    }
  }

  // 3) Create a basic cliente
  try {
    const body: Record<string, unknown> = { Nome: normalizedName || "Cliente" };
    if (cleanCnpj) body.CNPJ = cleanCnpj;
    if (cleanPhone) body.Telefone = cleanPhone;
    const created = await gsystemApiFetch("/clientes", "POST", body);
    const key = pickGsystemKey(created);
    if (key) return String(key);
  } catch (err) {
    console.error("[GSystem] failed to create cliente:", String(err).substring(0, 300));
  }

  return null;
}
