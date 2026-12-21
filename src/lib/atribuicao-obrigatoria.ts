/**
 * Toda conversa aberta no setor Atendimento precisa ter um atendente, até ser transferida para
 * outro setor (regra do Felipe, 21/12/2026). Canais com setor de entrada próprio (`setor_padrao`,
 * ex.: Seu Instalador → Agendamento) ficam de fora.
 * Usado pelo webhook (conversa que reabre já recebe atendente) e pela guarda de 1 minuto
 * (`atribuirConversasSemResponsavel`), que pega o que escapar. Puro para ficar testável.
 */
export const STATUS_SEM_GUARDA = ["finalizado", "aguardando_retorno"];

export type ChatGuarda = {
  id: string;
  status: string | null;
  assigned_to: string | null;
  sector_name: string | null;
  channel_id: string | null;
};

/** Setor em que a conversa precisa de atendente, ou null se não precisa (já tem, fechada ou em outro setor). */
export function setorQuePrecisaAtendente(c: ChatGuarda, setorEntradaDoCanal: string | null | undefined): string | null {
  if (c.assigned_to) return null;
  if (STATUS_SEM_GUARDA.includes(String(c.status ?? ""))) return null;
  const entrada = String(setorEntradaDoCanal ?? "").trim() || "Atendimento";
  if (entrada.toLowerCase() !== "atendimento") return null; // canal de outra empresa/setor de entrada
  const setor = String(c.sector_name ?? "").trim();
  if (setor && setor.toLowerCase() !== entrada.toLowerCase()) return null; // transferida: fica na fila do setor
  return entrada;
}
