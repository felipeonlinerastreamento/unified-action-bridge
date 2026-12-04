/**
 * Validates the incoming request against the CRON_SECRET env var.
 * The secret can be supplied via:
 *   - Authorization: Bearer <secret>
 *   - x-cron-secret: <secret>
 *   - ?cron_secret=<secret> query param (for cron services that can't set headers)
 * If CRON_SECRET is not configured, returns false (deny by default).
 */
export function isAuthorizedCronRequest(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const auth = request.headers.get("authorization") || "";
  const bearer = auth.toLowerCase().startsWith("bearer ")
    ? auth.slice(7).trim()
    : "";
  const headerSecret = request.headers.get("x-cron-secret") || "";
  let querySecret = "";
  try {
    const url = new URL(request.url);
    querySecret = url.searchParams.get("cron_secret") || "";
  } catch {
    // ignore
  }
  // Preferir o cabeçalho (x-cron-secret ou Authorization). O ?cron_secret= fica só por compatibilidade
  // com agendamentos antigos e deve ser removido quando todos enviarem o cabeçalho.
  return safeEqual(bearer, expected) || safeEqual(headerSecret, expected) || safeEqual(querySecret, expected);
}

export function unauthorizedCronResponse(): Response {
  return new Response(
    JSON.stringify({ error: "Unauthorized" }),
    { status: 401, headers: { "Content-Type": "application/json" } },
  );
}

/** Comparação em tempo constante, para não vazar o segredo por diferença de tempo de resposta. */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < y.length; i++) diff |= (x[i % (x.length || 1)] ?? 0) ^ y[i];
  return diff === 0;
}

let tokenBanco: { valor: string | null; ate: number } | null = null;

/** Token das rotinas guardado no banco (public.app_cron_token, migração 0100), com cache de 60 s. */
async function tokenDoBanco(): Promise<string | null> {
  if (tokenBanco && tokenBanco.ate > Date.now()) return tokenBanco.valor;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).from("app_cron_token").select("token").eq("id", 1).maybeSingle();
    tokenBanco = { valor: data?.token ?? null, ate: Date.now() + 60_000 };
  } catch {
    tokenBanco = { valor: null, ate: Date.now() + 10_000 };
  }
  return tokenBanco.valor;
}

/**
 * Rotina automática autorizada: CRON_SECRET (cabeçalho) ou o token do banco em x-app-cron-token
 * (é o que o pg_cron envia desde a migração 0100).
 */
export async function cronAutorizado(request: Request): Promise<boolean> {
  if (isAuthorizedCronRequest(request)) return true;
  const enviado = request.headers.get("x-app-cron-token");
  const banco = enviado ? await tokenDoBanco() : null;
  const ok = !!enviado && safeEqual(enviado, banco);
  if (!ok) {
    let rota = "";
    try { rota = new URL(request.url).pathname; } catch { /* */ }
    // Sem valores: só diz o que veio, para achar rotina recusada nos logs.
    console.warn(`[cron] recusado ${rota} x-cron-secret=${request.headers.has("x-cron-secret")} x-app-cron-token=${!!enviado} token-no-banco=${!!banco}`);
  }
  return ok;
}
