// Repasse dos eventos da Z-API de um canal para outro endereço (channels.repassar_webhook_url,
// migração 0115). Usado no número do Seu Instalador: a Z-API só aceita um webhook por evento,
// então o Gestão recebe e repassa o mesmo corpo ao sistema do Seu Instalador. Assim, a mensagem
// respondida pela Central de Agendamento (que volta como "enviada por mim") chega lá também e a
// conversa fica marcada como respondida. Falha no repasse nunca atrapalha o Gestão.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { urlRepasseValida } from "./central-agendamento";

const cache = new Map<string, { url: string | null; ate: number }>();

async function urlDoCanal(channelId: string): Promise<string | null> {
  const c = cache.get(channelId);
  if (c && c.ate > Date.now()) return c.url;
  let url: string | null = null;
  try {
    const { data, error } = await supabaseAdmin
      .from("channels")
      .select("repassar_webhook_url" as any)
      .eq("id", channelId)
      .maybeSingle();
    if (!error) url = urlRepasseValida((data as any)?.repassar_webhook_url);
  } catch {
    url = null;
  }
  cache.set(channelId, { url, ate: Date.now() + 60_000 });
  return url;
}

/** Repassa o corpo cru do evento, sem esperar a resposta do outro sistema (até 8 s). */
export function repassarEventoZapi(channelId: string, corpo: string): void {
  void (async () => {
    const url = await urlDoCanal(channelId);
    if (!url || !corpo) return;
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: corpo,
        signal: AbortSignal.timeout(8_000),
      });
      if (!r.ok) console.warn("[zapi-repasse] destino respondeu", r.status, { channelId });
    } catch (e) {
      console.warn("[zapi-repasse] falhou", { channelId, erro: String((e as Error)?.message || e) });
    }
  })();
}
