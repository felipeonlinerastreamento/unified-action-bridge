import { createFileRoute } from "@tanstack/react-router";

/**
 * Webhook da SMSMarket (cadastrar em Perfil › Webhook / API, método GET, event_type "all", canal SMS):
 * https://gestao.onlinerastreamento.com.br/api/public/hooks/configurador-sms?t=<token do Configurador>
 * Recebe status de entrega (campaign_id, id, status, date) e respostas do equipamento (status 4 + number, content).
 * O token da URL (cfg_sms_config.webhook_token) é a credencial; responde 200 rápido.
 */
async function tratar(request: Request) {
  const url = new URL(request.url);
  let p: Record<string, string> = Object.fromEntries(url.searchParams);
  if (request.method === "POST") {
    try {
      const t = await request.text();
      const j = t.trim().startsWith("{") ? JSON.parse(t) : Object.fromEntries(new URLSearchParams(t));
      p = { ...p, ...Object.fromEntries(Object.entries(j).map(([k, v]) => [k, String(v ?? "")])) };
    } catch { /* só a query */ }
  }
  const { tokenWebhook, aplicarStatus, aplicarResposta, marcarWebhookRecebido } = await import("@/lib/configurador.server");
  const esperado = await tokenWebhook();
  const enviado = p.t || (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!esperado || !enviado || enviado !== esperado) return new Response("não autorizado", { status: 401 });
  await marcarWebhookRecebido();
  const status = Number(p.status);
  try {
    if (status === 4 && (p.content ?? "").trim()) {
      await aplicarResposta({ campanha: p.campaign_id || null, numero: p.number || null, conteudo: p.content, data: p.date || null });
    } else if (Number.isFinite(status)) {
      await aplicarStatus({ campanha: p.campaign_id || null, smsId: p.id || null, status, data: p.date || null });
    }
  } catch (e) {
    console.warn("[configurador-sms] aviso não gravado", e instanceof Error ? e.message : e);
  }
  return new Response("ok", { status: 200 });
}

export const Route = createFileRoute("/api/public/hooks/configurador-sms")({
  server: { handlers: { GET: ({ request }) => tratar(request), POST: ({ request }) => tratar(request) } },
});
