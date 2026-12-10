import { supabase } from "@/integrations/supabase/client";

export interface EscalateGestaoInput {
  channelId?: string | null;
  companyId?: string | null;
  contactPhone?: string | null;
  contactName?: string | null;
  plate?: string | null;
  protocolBase?: string | null;
  sourceTicketId?: string | null;
  openedBy?: string | null;
}

export interface EscalateGestaoResult {
  success: boolean;
  sectorName: string;
  ticketId?: string;
  /** Já havia um chamado de Gestão aberto para a mesma origem: nada foi criado. */
  jaExistia?: boolean;
  error?: string;
}

// Trava contra clique repetido: enquanto um escalonamento da mesma origem está em andamento, os outros esperam
// e recebem o mesmo resultado (antes, vários cliques seguidos abriam um chamado cada — ex.: #12153 a #12160).
const emAndamento = new Map<string, Promise<EscalateGestaoResult>>();

function chaveOrigem(input: EscalateGestaoInput): string {
  return input.sourceTicketId || input.protocolBase || input.contactPhone || "";
}

export function escalateToGestao(input: EscalateGestaoInput): Promise<EscalateGestaoResult> {
  const chave = chaveOrigem(input);
  const atual = chave ? emAndamento.get(chave) : undefined;
  if (atual) return atual.then((r) => ({ ...r, jaExistia: r.success || r.jaExistia }));
  const p = escalar(input).finally(() => { if (chave) emAndamento.delete(chave); });
  if (chave) emAndamento.set(chave, p);
  return p;
}

/**
 * Cria automaticamente um chamado para o setor de Gestão usando as configurações
 * de `escalation_gestao_settings`. Reutilizado pelo botão "Gestão" no chat e no
 * detalhe de atendimento.
 */
async function escalar(input: EscalateGestaoInput): Promise<EscalateGestaoResult> {
  const { data: cfg } = await supabase
    .from("escalation_gestao_settings" as any)
    .select("*")
    .limit(1)
    .maybeSingle();

  const sectorName = (cfg as any)?.target_sector_name || "Gestão";
  const defaultNotes = (cfg as any)?.default_notes || "Atendimento escalado para análise da Gestão";
  const defaultCategory = (cfg as any)?.default_category || "Escalado para Gestão";
  const isEnabled = (cfg as any)?.is_enabled ?? true;
  if (!isEnabled) {
    return { success: false, sectorName, error: "Escalonamento para Gestão está desativado nas configurações." };
  }

  const protocolBase = input.protocolBase || input.sourceTicketId || "";

  // Já existe chamado de Gestão em aberto para a mesma origem? Não abre outro.
  let existente: any = null;
  if (input.sourceTicketId) {
    const { data } = await supabase.from("service_tickets").select("id")
      .eq("escalated_from_ticket_id", input.sourceTicketId).eq("escalated_to_gestao", true)
      .neq("status", "finalizado").limit(1).maybeSingle();
    existente = data;
  } else if (protocolBase) {
    const { data } = await supabase.from("service_tickets").select("id")
      .eq("escalated_to_gestao", true).eq("sector", sectorName).neq("status", "finalizado")
      .ilike("notes", `%Protocolo de origem: ${protocolBase}%`).limit(1).maybeSingle();
    existente = data;
  }
  if (existente) return { success: true, sectorName, ticketId: existente.id, jaExistia: true };

  const { data: inserted, error: insErr } = await supabase
    .from("service_tickets")
    .insert({
      attendance_id: `gestao-${Date.now()}`,
      channel_id: input.channelId || null,
      company_id: input.companyId || null,
      contact_phone: input.contactPhone || null,
      contact_name: input.contactName || null,
      plate: input.plate || null,
      status: "aberto" as const,
      opened_by: input.openedBy || null,
      sector: sectorName,
      category: defaultCategory,
      notes: `${defaultNotes}${protocolBase ? `\n\nProtocolo de origem: ${protocolBase}` : ""}`,
      escalated_to_gestao: true,
      escalated_from_ticket_id: input.sourceTicketId || null,
    } as any)
    .select("id")
    .maybeSingle();

  if (insErr) {
    return { success: false, sectorName, error: insErr.message };
  }

  if (input.sourceTicketId) {
    await supabase
      .from("service_tickets")
      .update({ escalated_to_gestao: true } as any)
      .eq("id", input.sourceTicketId);
  }

  return { success: true, sectorName, ticketId: (inserted as any)?.id };
}
