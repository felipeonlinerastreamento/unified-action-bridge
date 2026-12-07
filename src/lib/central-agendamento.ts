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

/** Identificador de grupo do WhatsApp só com dígitos (o mesmo grupo tem o mesmo número nos dois canais). */
export function chaveDoGrupo(numero: string | null | undefined): string | null {
  const raw = String(numero || "");
  const ehGrupo = /@g\.us/i.test(raw) || /-\d{8,}/.test(raw) || /-group$/i.test(raw) || raw.replace(/\D/g, "").length > 15;
  if (!ehGrupo) return null;
  const digitos = raw.split("@")[0].replace(/-group$/i, "").replace(/\D/g, "");
  return digitos || null;
}

/**
 * Grupo do WhatsApp que tem os dois números (Online e Seu Instalador) aparece uma vez só na Central de
 * Agendamento (pedido do Felipe, 07/12/2026): fica a conversa do número de outra empresa (Seu Instalador),
 * que é por onde a equipe responde, marcada com as outras empresas em `_tambemEm`. A cópia da Online
 * continua no Chat principal. Conversas individuais não mudam.
 */
export function unificarGruposEntreEmpresas<
  T extends { attendanceId?: string; _channelId?: string; contact?: { number?: string | null }; lastMessage?: { utcDhMessage?: string | null } },
>(chats: T[], empresaDoCanal: (channelId: string) => string): (T & { _tambemEm?: string[] })[] {
  const porGrupo = new Map<string, T[]>();
  for (const c of chats) {
    const chave = chaveDoGrupo(c.contact?.number);
    if (!chave) continue;
    const lista = porGrupo.get(chave) ?? [];
    lista.push(c);
    porGrupo.set(chave, lista);
  }
  const escondidos = new Set<T>();
  const tambemEm = new Map<T, string[]>();
  const t = (c: T) => new Date(c.lastMessage?.utcDhMessage || 0).getTime() || 0;
  for (const lista of porGrupo.values()) {
    const canais = new Set(lista.map((c) => c._channelId));
    if (lista.length < 2 || canais.size < 2) continue;
    // Prefere o número de outra empresa; entre iguais, a mensagem mais recente.
    const ordenada = [...lista].sort((a, b) => {
      const ea = empresaDoCanal(a._channelId || "") ? 1 : 0;
      const eb = empresaDoCanal(b._channelId || "") ? 1 : 0;
      return eb - ea || t(b) - t(a);
    });
    const fica = ordenada[0];
    const empresaFica = empresaDoCanal(fica._channelId || "") || "Online";
    const outras = new Set<string>();
    for (const c of ordenada.slice(1)) {
      escondidos.add(c);
      const e = empresaDoCanal(c._channelId || "") || "Online";
      if (e !== empresaFica) outras.add(e);
    }
    tambemEm.set(fica, [...outras]);
  }
  return chats
    .filter((c) => !escondidos.has(c))
    .map((c) => (tambemEm.has(c) ? { ...c, _tambemEm: tambemEm.get(c) } : c));
}
