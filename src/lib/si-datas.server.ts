// Rotina (pg_cron → /api/public/hooks/si-datas-servico): quando o Seu Instalador define ou muda a data do
// serviço de um termo enviado, comenta no chamado e usa o mesmo dia como liberação no Laboratório.
import { comentarioDataServico, dataDaOS, diaSP, osDaSolicitacao } from "./si-datas";

export async function sincronizarDatasSeuInstalador(limite = 60) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { lerSeuInstalador } = await import("./seu-instalador.functions");
  const admin = supabaseAdmin as any;
  const desde = new Date(Date.now() - 45 * 86_400_000).toISOString();
  const { data: termos, error } = await admin.from("technical_service_terms")
    .select("id, ticket_id, schedule_kind, schedule_reference, si_os_id, si_data_servico, service_tickets!inner(status)")
    .eq("status", "enviada").in("schedule_kind", ["solicitacao", "agendamento"])
    .not("schedule_reference", "is", null).not("ticket_id", "is", null)
    .neq("service_tickets.status", "finalizado")
    .gte("scheduled_at", desde)
    .order("si_verificado_em", { ascending: true, nullsFirst: true })
    .limit(limite);
  if (error) throw new Error(error.message);
  let verificados = 0, comentados = 0;
  const erros: string[] = [];
  for (const t of termos ?? []) {
    verificados++;
    try {
      let os: string | null = t.si_os_id ?? (t.schedule_kind === "agendamento" ? String(t.schedule_reference) : null);
      if (!os) os = osDaSolicitacao(await lerSeuInstalador(`/requests/${encodeURIComponent(t.schedule_reference)}`));
      const agora = new Date().toISOString();
      if (!os) { await admin.from("technical_service_terms").update({ si_verificado_em: agora }).eq("id", t.id); continue; }
      const { scheduledAt, tecnico } = dataDaOS(await lerSeuInstalador(`/orders/${encodeURIComponent(os)}`));
      const patch: Record<string, unknown> = { si_os_id: os, si_verificado_em: agora };
      const texto = scheduledAt ? comentarioDataServico(t.si_data_servico, scheduledAt, tecnico) : null;
      if (scheduledAt && texto) {
        patch.si_data_servico = scheduledAt;
        await admin.from("ticket_comments").insert({ ticket_id: t.ticket_id, user_id: null, comment_type: "status_change", content: texto });
        await admin.from("service_tickets").update({ liberacao_date: diaSP(scheduledAt) }).eq("id", t.ticket_id);
        comentados++;
      }
      await admin.from("technical_service_terms").update(patch).eq("id", t.id);
    } catch (e: any) {
      erros.push(`${t.id}: ${e?.message ?? e}`);
      await admin.from("technical_service_terms").update({ si_verificado_em: new Date().toISOString() }).eq("id", t.id);
    }
  }
  return { verificados, comentados, erros: erros.slice(0, 5) };
}
