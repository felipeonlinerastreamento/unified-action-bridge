/** Guarda de 1 minuto: toda conversa aberta no setor de entrada recebe atendente (ver atribuicao-obrigatoria.ts). */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { setorQuePrecisaAtendente, STATUS_SEM_GUARDA } from "@/lib/atribuicao-obrigatoria";

export async function escolherAtendente(setor: string): Promise<string | null> {
  const { data } = await supabaseAdmin.rpc("pick_least_loaded_agent", { _sector: setor });
  if (data) return data as string;
  const { data: qualquer } = await supabaseAdmin.rpc("pick_least_loaded_agent_any", { _sector: setor });
  return (qualquer as string | null) || null;
}

export async function atribuirConversasSemResponsavel(): Promise<number> {
  const { data: chats } = await supabaseAdmin
    .from("zapi_chats")
    .select("id, status, assigned_to, sector_name, channel_id")
    .is("assigned_to", null)
    .not("status", "in", `(${STATUS_SEM_GUARDA.join(",")})`)
    .limit(200);
  if (!chats?.length) return 0;
  const canais = [...new Set(chats.map((c: any) => c.channel_id).filter(Boolean))];
  const { data: chs } = await supabaseAdmin.from("channels").select("id, setor_padrao").in("id", canais);
  const entrada = new Map((chs || []).map((c: any) => [c.id, c.setor_padrao as string | null]));
  let feitos = 0;
  for (const c of chats as any[]) {
    const setor = setorQuePrecisaAtendente(c, entrada.get(c.channel_id));
    if (!setor) continue;
    const quem = await escolherAtendente(setor);
    if (!quem) continue;
    const { data: upd } = await supabaseAdmin
      .from("zapi_chats")
      .update({ assigned_to: quem, sector_name: setor, status: c.status === "aguardando" ? "em_atendimento" : c.status } as any)
      .eq("id", c.id)
      .is("assigned_to", null)
      .select("id");
    if (!upd?.length) continue;
    feitos++;
    try {
      await supabaseAdmin.from("attendance_event_logs").insert({
        event_type: "auto_assigned_by_rule",
        chat_id: c.id,
        message: `Conversa sem atendente no setor ${setor}: atribuída automaticamente (toda conversa precisa de um atendente até ser transferida).`,
        metadata: { reason: "guarda_sem_responsavel", sector: setor, assigned_to: quem } as any,
      } as any);
    } catch { /* auditoria não trava */ }
  }
  return feitos;
}
