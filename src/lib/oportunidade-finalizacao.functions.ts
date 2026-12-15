import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { notasOportunidadeFinalizacao, tituloOportunidade } from "@/lib/oportunidade-finalizacao";

const soDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/**
 * Finalização de chat com categoria "Assuntos comerciais" + "Lançar CRM": deixa uma oportunidade em
 * aberto no CRM (Pipeline, origem "chat_comercial") com o atendente como responsável. Usa o cliente
 * do usuário (RLS + modo teste marcam o registro), liga contato/empresa do chamado e comenta no protocolo.
 */
export const lancarOportunidadeFinalizacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { ticketId: string; observacao?: string; responsavelId?: string }) => {
    if (!input?.ticketId || typeof input.ticketId !== "string") throw new Error("ticketId obrigatório");
    const resp = typeof input.responsavelId === "string" && /^[0-9a-f-]{36}$/i.test(input.responsavelId) ? input.responsavelId : null;
    return { ticketId: input.ticketId, observacao: String(input.observacao ?? "").slice(0, 2000), responsavelId: resp };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const db = supabase as any;

    const { data: ticket } = await db.from("service_tickets")
      .select("id, protocol_number, contact_name, contact_phone, company_id").eq("id", data.ticketId).maybeSingle();
    if (!ticket) throw new Error("Chamado não encontrado.");

    const fone = soDigitos(ticket.contact_phone);
    let contato: any = null;
    if (fone.length >= 8) {
      const { data: cs } = await db.from("crm_contacts").select("id, name, phone, email, company_id, referral_id")
        .ilike("phone", `%${fone.slice(-8)}%`).limit(1);
      contato = cs?.[0] ?? null;
    }
    const companyId = ticket.company_id ?? contato?.company_id ?? null;
    const empresa = companyId
      ? (await db.from("companies").select("id, name, cnpj").eq("id", companyId).maybeSingle()).data
      : null;

    const { data: stage } = await db.from("crm_pipeline_stages").select("id, default_probability")
      .eq("is_won", false).eq("is_lost", false).order("position").limit(1).maybeSingle();
    const { data: perfil } = await db.from("profiles").select("name").eq("user_id", userId).maybeSingle();

    const protocolo = ticket.protocol_number ? `#${String(ticket.protocol_number).padStart(5, "0")}` : null;
    const cliente = empresa?.name ?? contato?.name ?? ticket.contact_name ?? null;

    const { data: opp, error } = await db.from("crm_opportunities").insert({
      title: tituloOportunidade(cliente),
      contact_id: contato?.id ?? null,
      company_id: companyId,
      company_name: empresa?.name ?? null,
      cnpj: empresa?.cnpj ? soDigitos(empresa.cnpj) : null,
      contact_name: contato?.name ?? ticket.contact_name ?? null,
      contact_phone: contato?.phone ?? ticket.contact_phone ?? null,
      contact_email: contato?.email ?? null,
      referral_id: contato?.referral_id ?? null,
      stage_id: stage?.id ?? null,
      probability: stage?.default_probability ?? undefined,
      expected_value: 0,
      opportunity_type: "new",
      source: "chat_comercial",
      status: "open",
      owner_id: userId,
      created_by: userId,
      notes: notasOportunidadeFinalizacao({ observacao: data.observacao, protocolo, atendente: perfil?.name ?? null }),
    }).select("id").maybeSingle();
    if (error || !opp) throw new Error(`Não foi possível lançar a oportunidade: ${error?.message ?? "sem retorno"}`);

    // Dono = operador com quem o chat estava (ex.: chat na fila do Renato finalizado por outra pessoa).
    // O insert acima é do próprio usuário (RLS); a troca de dono vai pelo service role, só para perfil ativo.
    let responsavelNome: string | null = null;
    if (data.responsavelId && data.responsavelId !== userId) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const adm = supabaseAdmin as any;
      const { data: resp } = await adm.from("profiles").select("name, is_active").eq("user_id", data.responsavelId).maybeSingle();
      if (resp && resp.is_active !== false) {
        const { error: eOwner } = await adm.from("crm_opportunities").update({ owner_id: data.responsavelId }).eq("id", opp.id);
        if (!eOwner) {
          responsavelNome = resp.name ?? null;
          await adm.from("notifications").insert({
            user_id: data.responsavelId,
            title: "💼 Oportunidade no CRM",
            message: `${tituloOportunidade(cliente)} — lançada na finalização do atendimento${protocolo ? ` ${protocolo}` : ""}. Está com você em CRM › Oportunidades.`,
            type: "crm_oportunidade_chat",
            show_as_popup: true,
            ticket_id: ticket.id,
            metadata: { opportunity_id: opp.id, link: `/crm?tab=pipeline&opp=${opp.id}` },
          });
        }
      }
    }

    await db.from("ticket_comments").insert({
      ticket_id: ticket.id, user_id: userId, comment_type: "system",
      content: `💼 Oportunidade lançada no CRM (CRM › Oportunidades, em aberto)${responsavelNome ? ` — responsável: ${responsavelNome}` : ""}.`,
    });
    return { opportunityId: opp.id as string, responsavelNome };
  });
