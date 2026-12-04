// Cliente da API do Seu Instalador (só no servidor). Usado pelas telas da Agenda
// (seu-instalador.functions.ts) e pela Central de Agendamento.
/** Base da API do Seu Instalador (SEU_INSTALADOR_API_BASE quando ele sair do Lovable). */
// Lido só no servidor (dentro das funções), nunca no carregamento do módulo no navegador.
function apiBase(): string {
  return (
    (process.env.SEU_INSTALADOR_API_BASE || "").trim().replace(/\/+$/, "") ||
    "https://seuinstalador-com-br.lovable.app/api/public/integrations/v1"
  );
}

export type CallOptions = {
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

export async function callApi<T>(opts: CallOptions): Promise<T> {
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

export async function resolveUserName(context: any): Promise<string> {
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
