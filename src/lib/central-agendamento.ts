// Central de Agendamento: quais conversas entram e de qual empresa são.
export type CanalCA = { id: string; name?: string | null; empresa?: string | null; setor_padrao?: string | null; is_active?: boolean | null };

/** Nome da empresa do canal: o campo "Empresa"; sem ele, Online. */
export function empresaDoCanal(canal: CanalCA | undefined): string {
  return (canal?.empresa || "").trim() || "Online";
}

const ehAgendamento = (setor: unknown) =>
  String(setor ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().includes("agend");

/**
 * Entram: conversas do setor Agendamento (qualquer canal) e todas as conversas de canais de outra empresa.
 * Ordem: quem está esperando resposta primeiro (mais antigo no topo), depois as demais pela última mensagem.
 */
export function conversasDaCentralAgendamento<T extends { channel_id: string; sector_name?: string | null; status: string; unread_count?: number | null; last_message_at?: string | null; created_at: string }>(
  chats: T[],
  canais: CanalCA[],
): (T & { empresa: string })[] {
  const porId = new Map(canais.map((c) => [c.id, c]));
  const esperando = (c: T) => c.status === "aguardando" || Number(c.unread_count || 0) > 0;
  const t = (c: T) => new Date(c.last_message_at || c.created_at).getTime();
  return chats
    .filter((c) => ehAgendamento(c.sector_name) || !!(porId.get(c.channel_id)?.empresa || "").trim())
    .map((c) => ({ ...c, empresa: empresaDoCanal(porId.get(c.channel_id)) }))
    .sort((a, b) => {
      const ea = esperando(a), eb = esperando(b);
      if (ea !== eb) return ea ? -1 : 1;
      return ea ? t(a) - t(b) : t(b) - t(a);
    });
}
