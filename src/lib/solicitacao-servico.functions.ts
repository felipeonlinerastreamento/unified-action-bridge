// Solicitação de serviço técnico pela conversa (menu Ações): checklist interno → observação do chamado,
// termo de aceite enviado sozinho ao contato responsável, chamado e conversa no setor Agendamento com
// sussurro do checklist. Na resposta do termo, aviso na própria conversa (aceite → Agendamento; recusa →
// volta para quem abriu). Regras puras em ./solicitacao-servico.ts.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { NOMES_SOLICITACAO, textoChecklist, validarSolicitacao, type DadosSolicitacao, type TipoSolicitacao } from "./solicitacao-servico";

export const SETOR_AGENDAMENTO = "Agendamento";

const dadosSchema = z.object({
  endereco: z.string().max(500).default(""),
  contatoNome: z.string().max(200).default(""),
  contatoTelefone: z.string().max(40).default(""),
  placa: z.string().max(12).default(""),
  equipamentoId: z.string().max(100).optional(),
  localOcultacao: z.string().max(300).optional(),
  procedimentos: z.array(z.object({
    item: z.string().max(100),
    situacao: z.enum(["feito", "nao_foi_possivel", ""]),
    motivo: z.string().max(500).optional(),
  })).max(10).optional(),
});

const placaLimpa = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");

async function sussurro(admin: any, chatId: string | null, texto: string, userId: string | null) {
  if (!chatId) return;
  await admin.from("zapi_messages").insert({
    chat_id: chatId, from_me: true, is_whisper: true, whisper_author: userId, sent_by_user_id: userId, text: texto, status: "sent",
  });
}

async function usuariosDoSetor(admin: any, nome: string): Promise<string[]> {
  const { data: setores } = await admin.from("sectors").select("id").ilike("name", nome);
  const ids = (setores ?? []).map((s: any) => s.id);
  if (!ids.length) return [];
  const { data } = await admin.from("user_sector_assignments").select("user_id").in("sector_id", ids);
  const todos = [...new Set((data ?? []).map((r: any) => r.user_id).filter(Boolean))] as string[];
  if (!todos.length) return [];
  const { data: ativos } = await admin.from("profiles").select("user_id").in("user_id", todos).eq("is_active", true);
  return (ativos ?? []).map((p: any) => p.user_id);
}

/** Registra o checklist, envia o termo e passa o chamado e a conversa para o Agendamento. */
export const registrarSolicitacaoServico = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    chatId: z.string().uuid(),
    channelId: z.string().uuid().nullable().optional(),
    companyId: z.string().uuid().nullable().optional(),
    clientName: z.string().max(200).default(""),
    contactPhone: z.string().max(40).default(""),
    contactName: z.string().max(200).default(""),
    tipo: z.enum(["instalacao", "manutencao", "retirada"]),
    /** Termo escolhido no menu (Configurações › CRM › Termos); vazio = o padrão do tipo. */
    termType: z.string().max(40).optional(),
    dados: dadosSchema,
  }).parse)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const sb = context.supabase as any;
    const tipo = data.tipo as TipoSolicitacao;
    const dados = { ...data.dados, placa: placaLimpa(data.dados.placa) } as DadosSolicitacao;
    const faltam = validarSolicitacao(tipo, dados);
    if (faltam.length) throw new Error(`Preencha: ${faltam.join(", ")}.`);
    const nomeServico = NOMES_SOLICITACAO[tipo];

    // Termo padrão do tipo de serviço (Configurações › CRM › Termos de serviço técnico).
    const { data: tipos } = await admin.from("technical_term_types").select("key, is_active, default_service_type");
    const { defaultTermFor } = await import("./technical-terms");
    let termType = defaultTermFor(tipo, tipos ?? []) || ((tipos ?? []).find((t: any) => t.key === tipo && t.is_active)?.key ?? "");
    if (data.termType) {
      if (!(tipos ?? []).some((t: any) => t.key === data.termType && t.is_active)) throw new Error("Este termo não existe ou está inativo.");
      termType = data.termType;
    }
    if (!termType) throw new Error(`Não há termo de ${nomeServico} ativo. Cadastre em Configurações › CRM › Termos de serviço técnico.`);

    // Chamado aberto da conversa (fora o de teste de equipamento) ou um novo.
    const { data: abertos } = await sb.from("service_tickets").select("id, sector, notes, plate, protocol_number, category")
      .eq("attendance_id", data.chatId).neq("status", "finalizado").order("created_at", { ascending: false }).limit(10);
    let ticket: any = (abertos ?? []).find((t: any) => !/teste de equipamento/i.test(String(t.category ?? ""))) ?? null;
    if (ticket) {
      const { data: ativos } = await admin.from("technical_service_terms").select("id, status")
        .eq("ticket_id", ticket.id).in("status", ["pendente", "aceito", "enviada"]).limit(1);
      if (ativos?.length) throw new Error(`O chamado #${ticket.protocol_number} já tem termo de serviço técnico em andamento.`);
    } else {
      const { data: novo, error } = await sb.from("service_tickets").insert({
        attendance_id: data.chatId, channel_id: data.channelId || null, company_id: data.companyId || null,
        contact_phone: data.contactPhone || null, contact_name: data.contactName || null, plate: dados.placa,
        category: nomeServico, status: "aberto", opened_by: context.userId,
      }).select("id, sector, notes, plate, protocol_number, category").single();
      if (error || !novo) throw new Error(error?.message || "Não foi possível abrir o chamado.");
      ticket = novo;
    }
    const setorOrigem = String(ticket.sector || "").trim() || "Atendimento";
    const texto = textoChecklist(tipo, dados);

    const { criarTermoTecnicoCore } = await import("./technical-terms.functions");
    const termo = await criarTermoTecnicoCore(context, {
      serviceType: tipo, termType, ticketId: ticket.id, companyId: data.companyId || null,
      clientName: data.clientName, plate: dados.placa, equipmentId: dados.equipamentoId ?? "",
      address: dados.endereco, responsibleName: dados.contatoNome, responsiblePhone: dados.contatoTelefone,
      responsibleEmail: "", description: "", checklist: [], sendWhatsapp: true, sendEmail: false,
    } as any, { checklistInterno: true });

    await admin.from("service_tickets").update({
      notes: [String(ticket.notes ?? "").trim(), texto].filter(Boolean).join("\n\n"),
      sector: SETOR_AGENDAMENTO, assigned_to: null, plate: ticket.plate || dados.placa,
    }).eq("id", ticket.id);
    await admin.from("ticket_comments").insert({ ticket_id: ticket.id, user_id: context.userId, comment_type: "comentario", content: texto });
    await admin.from("zapi_chats").update({ sector_name: SETOR_AGENDAMENTO, assigned_to: null }).eq("id", data.chatId);
    await admin.from("solicitacoes_servico").insert({
      chat_id: data.chatId, ticket_id: ticket.id, term_id: termo.id, tipo, dados, setor_origem: setorOrigem, criado_por: context.userId,
    });

    const { data: prof } = await admin.from("profiles").select("name").eq("user_id", context.userId).maybeSingle();
    const enviado = termo.sent.length ? `Termo enviado por ${termo.sent.join(" e ")} para ${dados.contatoNome}.` : `Termo criado, mas não foi enviado${Object.values(termo.errors ?? {}).length ? `: ${Object.values(termo.errors).join("; ")}` : ""}.`;
    await sussurro(admin, data.chatId, [
      `📋 Solicitação de ${nomeServico} — protocolo #${String(ticket.protocol_number ?? "").padStart(5, "0")} (por ${prof?.name ?? "equipe"})`,
      texto, "", enviado, "Chamado e conversa passaram para o setor Agendamento. Aguardando o aceite do cliente.",
    ].join("\n"), context.userId);

    return { ok: true, protocolo: ticket.protocol_number as number, termoId: termo.id, enviado: termo.sent, erros: termo.errors };
  });

/** Situação da última solicitação da conversa (menu Ações) e dados para a solicitação ao Seu Instalador. */
export const situacaoServicoDaConversa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ chatId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const { data: sol } = await sb.from("solicitacoes_servico").select("id, tipo, dados, ticket_id, term_id, criado_em")
      .eq("chat_id", data.chatId).order("criado_em", { ascending: false }).limit(1).maybeSingle();
    if (!sol) return null;
    const [{ data: termo }, { data: ticket }] = await Promise.all([
      sb.from("technical_service_terms").select("id, status, client_name, plate, address, responsible_name, responsible_phone, responder_note").eq("id", sol.term_id).maybeSingle(),
      sb.from("service_tickets").select("id, protocol_number, status").eq("id", sol.ticket_id).maybeSingle(),
    ]);
    const { protocolPrefix } = await import("./technical-service-cycle");
    const protocolo = ticket?.protocol_number != null ? String(ticket.protocol_number).padStart(5, "0") : null;
    return {
      tipo: sol.tipo as TipoSolicitacao,
      termoStatus: (termo?.status ?? null) as string | null,
      motivoRecusa: termo?.responder_note ?? null,
      protocolo,
      chamadoAberto: ticket?.status !== "finalizado",
      prefill: termo ? {
        id: termo.id,
        clientName: termo.client_name,
        plate: termo.plate,
        address: termo.address,
        contactName: termo.responsible_name,
        contactPhone: termo.responsible_phone,
        contactEmail: null,
        description: `${protocolPrefix({ protocol: protocolo, clientName: termo.client_name })}\n${textoChecklist(sol.tipo, sol.dados)}`,
      } : null,
    };
  });

/**
 * Depois da resposta do cliente ao termo: aviso na conversa e roteamento. Devolve true quando o termo é
 * de uma solicitação feita pela conversa (aí o aviso genérico ao criador do termo não é necessário).
 */
export async function aposRespostaDoTermo(admin: any, termoId: string, decisao: "accept" | "reject", resumo: string): Promise<boolean> {
  const { data: sol } = await admin.from("solicitacoes_servico").select("id, chat_id, ticket_id, tipo, setor_origem, criado_por")
    .eq("term_id", termoId).maybeSingle();
  if (!sol) return false;
  const { data: chat } = sol.chat_id ? await admin.from("zapi_chats").select("id, channel_id, contact_name").eq("id", sol.chat_id).maybeSingle() : { data: null };
  const meta = { chat_id: sol.chat_id, channel_id: chat?.channel_id ?? null, ticket_id: sol.ticket_id, technical_term_id: termoId };
  const nome = NOMES_SOLICITACAO[sol.tipo as TipoSolicitacao] ?? "serviço";
  if (decisao === "accept") {
    await sussurro(admin, sol.chat_id, `✅ Termo de ${nome} ACEITO.\n${resumo}\nAgendamento: envie a solicitação ao Seu Instalador em Ações › Enviar ao Seu Instalador.`, null);
    const destinos = await usuariosDoSetor(admin, SETOR_AGENDAMENTO);
    if (destinos.length) {
      await admin.from("notifications").insert(destinos.map((user_id) => ({
        user_id, type: "technical_term", title: `✅ Termo de ${nome} aceito${chat?.contact_name ? `: ${chat.contact_name}` : ""}`,
        message: `${resumo}\nJá pode enviar a solicitação ao Seu Instalador.`, show_as_popup: true, metadata: meta,
      })));
    }
  } else {
    const setor = sol.setor_origem || "Atendimento";
    await admin.from("service_tickets").update({ sector: setor, assigned_to: sol.criado_por }).eq("id", sol.ticket_id);
    if (sol.chat_id) await admin.from("zapi_chats").update({ sector_name: setor, assigned_to: sol.criado_por }).eq("id", sol.chat_id);
    await sussurro(admin, sol.chat_id, `❌ Termo de ${nome} RECUSADO.\n${resumo}\nO chamado e a conversa voltaram para quem abriu a solicitação.`, null);
    if (sol.criado_por) {
      await admin.from("notifications").insert({
        user_id: sol.criado_por, type: "technical_term", title: `❌ Termo de ${nome} recusado${chat?.contact_name ? `: ${chat.contact_name}` : ""}`,
        message: `${resumo}\nO chamado voltou para você.`, show_as_popup: true, metadata: meta,
      });
    }
  }
  return true;
}
