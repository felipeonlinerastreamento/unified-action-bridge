import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { lerValor, notasOportunidadeFinalizacao, tituloOportunidade, validarOportunidade } from "@/lib/oportunidade-finalizacao";

const soDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/**
 * Finalização de chat com categoria "Assuntos comerciais": o atendente lança a oportunidade no
 * CRM (Pipeline, origem "chat_comercial") e ela fica com ele (owner = atendente). Usa o cliente
 * do usuário (RLS + modo teste marcam o registro), liga contato/empresa do chamado e comenta no protocolo.
 */
export const lancarOportunidadeFinalizacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { ticketId: string; titulo: string; valorMensal?: string; categoriaId?: string; observacao?: string }) => {
    if (!input?.ticketId || typeof input.ticketId !== "string") throw new Error("ticketId obrigatório");
    const form = {
      titulo: String(input.titulo ?? "").slice(0, 120),
      valorMensal: String(input.valorMensal ?? ""),
      categoriaId: String(input.categoriaId ?? ""),
      observacao: String(input.observacao ?? "").slice(0, 2000),
    };
    const erro = validarOportunidade(form);
    if (erro) throw new Error(erro);
    return { ticketId: input.ticketId, ...form };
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
      title: tituloOportunidade(data.titulo, cliente),
      contact_id: contato?.id ?? null,
      company_id: companyId,
      company_name: empresa?.name ?? null,
      cnpj: empresa?.cnpj ? soDigitos(empresa.cnpj) : null,
      contact_name: contato?.name ?? ticket.contact_name ?? null,
      contact_phone: contato?.phone ?? ticket.contact_phone ?? null,
      contact_email: contato?.email ?? null,
      referral_id: contato?.referral_id ?? null,
      category_id: data.categoriaId || null,
      stage_id: stage?.id ?? null,
      probability: stage?.default_probability ?? undefined,
      expected_value: lerValor(data.valorMensal) ?? 0,
      opportunity_type: "new",
      source: "chat_comercial",
      status: "open",
      owner_id: userId,
      created_by: userId,
      notes: notasOportunidadeFinalizacao({ observacao: data.observacao, protocolo, atendente: perfil?.name ?? null }),
    }).select("id").maybeSingle();
    if (error || !opp) throw new Error(`Não foi possível lançar a oportunidade: ${error?.message ?? "sem retorno"}`);

    await db.from("ticket_comments").insert({
      ticket_id: ticket.id, user_id: userId, comment_type: "system",
      content: `💼 Oportunidade lançada no CRM pelo atendente: ${data.titulo.trim()} (CRM › Oportunidades).`,
    });
    return { opportunityId: opp.id as string };
  });
