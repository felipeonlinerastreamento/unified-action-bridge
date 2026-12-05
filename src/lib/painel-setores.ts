// Painel TV: uma linha por setor (Atendimento e Agendamento), cada uma com as próprias métricas.

export type SetorPainel = "atendimento" | "agendamento";

export const SETORES_PAINEL: { chave: SetorPainel; nome: string }[] = [
  { chave: "atendimento", nome: "Atendimento" },
  { chave: "agendamento", nome: "Agendamento" },
];

const norm = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Setor de um chat pelo nome do setor. Sem setor = Atendimento (porta de entrada). Outros setores ficam fora. */
export function setorDoChat(sectorName: unknown): SetorPainel | null {
  const n = norm(sectorName);
  if (!n) return "atendimento";
  if (n.includes("agend")) return "agendamento";
  if (n.includes("atendimento")) return "atendimento";
  return null;
}

/** Setor de um chamado: categoria "Agendamento" conta para Agendamento; depois o setor; sem setor = Atendimento. */
export function setorDoChamado(t: { sector?: unknown; category?: unknown }): SetorPainel | null {
  if (norm(t.category).includes("agend")) return "agendamento";
  return setorDoChat(t.sector);
}

export type MetricasSetor = {
  aguardando: number;
  maisAntigoMin: number;
  emAtendimento: number;
  finalizadosHoje: number;
  tmrMin: number;
  tmaMin: number;
  operadoresOnline: number;
  proximos: { nome: string; minutos: number }[];
};

type Chat = { id: string; status: string; sector_name?: string | null; contact_name?: string | null; phone?: string | null; unread_count?: number | null; created_at: string; last_message_at?: string | null };
type Chamado = { sector?: unknown; category?: unknown; created_at: string; closed_at: string };

const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

export function metricasPorSetor(p: {
  agora: number;
  chatsAbertos: Chat[];
  fechadosHoje: Chamado[];
  chatsHoje: { id: string; created_at: string; sector_name?: string | null }[];
  primeiraRespostaPorChat: Map<string, number>;
  /** user_ids online por setor (já filtrados pelo tempo de "online"). */
  onlinePorSetor: Record<SetorPainel, number>;
}): Record<SetorPainel, MetricasSetor> {
  const min = (iso?: string | null) => (iso ? Math.max(0, Math.floor((p.agora - new Date(iso).getTime()) / 60000)) : 0);
  const out = {} as Record<SetorPainel, MetricasSetor>;
  for (const { chave } of SETORES_PAINEL) {
    const chats = p.chatsAbertos.filter((c) => setorDoChat(c.sector_name) === chave);
    const ref = (c: Chat) => c.last_message_at || c.created_at;
    const aguardando = chats
      .filter((c) => c.status === "aguardando" || (c.status !== "bot" && Number(c.unread_count || 0) > 0))
      .sort((a, b) => new Date(ref(a)).getTime() - new Date(ref(b)).getTime());
    const fechados = p.fechadosHoje.filter((t) => setorDoChamado(t) === chave);
    const tma = fechados
      .map((t) => (new Date(t.closed_at).getTime() - new Date(t.created_at).getTime()) / 60000)
      .filter((v) => v >= 0 && v < 24 * 60);
    const tmr: number[] = [];
    for (const c of p.chatsHoje) {
      if (setorDoChat(c.sector_name) !== chave) continue;
      const primeira = p.primeiraRespostaPorChat.get(c.id);
      if (primeira === undefined) continue;
      const d = (primeira - new Date(c.created_at).getTime()) / 60000;
      if (d >= 0 && d < 24 * 60) tmr.push(d);
    }
    out[chave] = {
      aguardando: aguardando.length,
      maisAntigoMin: aguardando.length ? min(ref(aguardando[0])) : 0,
      emAtendimento: chats.filter((c) => c.status === "em_atendimento").length,
      finalizadosHoje: fechados.length,
      tmrMin: media(tmr),
      tmaMin: media(tma),
      operadoresOnline: p.onlinePorSetor[chave] ?? 0,
      proximos: aguardando.slice(0, 3).map((c) => ({ nome: c.contact_name || c.phone || "—", minutos: min(ref(c)) })),
    };
  }
  return out;
}
