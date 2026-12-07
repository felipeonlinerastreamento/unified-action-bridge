// Kanban da Central de Agendamento: regras puras (testadas).
export type ColunaKanban = { id: string; nome: string; cor: string; ordem: number; ativo?: boolean };

export const CORES_KANBAN: Record<string, string> = {
  slate: "border-t-slate-400",
  blue: "border-t-blue-500",
  amber: "border-t-amber-500",
  emerald: "border-t-emerald-500",
  violet: "border-t-violet-500",
  rose: "border-t-rose-500",
  cyan: "border-t-cyan-500",
  orange: "border-t-orange-500",
};
export const NOMES_CORES: Record<string, string> = {
  slate: "Cinza", blue: "Azul", amber: "Amarelo", emerald: "Verde", violet: "Roxo", rose: "Vermelho", cyan: "Ciano", orange: "Laranja",
};

/** Distribui as conversas nas colunas ativas; sem coluna (ou coluna removida) vai para a primeira. */
export function agruparPorColuna<T extends { kanbanColunaId?: string | null }>(colunas: ColunaKanban[], chats: T[]): Record<string, T[]> {
  const ativas = colunas.filter((c) => c.ativo !== false).sort((a, b) => a.ordem - b.ordem);
  const out: Record<string, T[]> = {};
  for (const c of ativas) out[c.id] = [];
  if (!ativas.length) return out;
  for (const chat of chats) {
    const id = chat.kanbanColunaId && out[chat.kanbanColunaId] ? chat.kanbanColunaId : ativas[0].id;
    out[id].push(chat);
  }
  return out;
}

/** Nova ordem depois de mover uma coluna para a esquerda (-1) ou direita (+1). */
export function moverColuna(colunas: ColunaKanban[], id: string, direcao: -1 | 1): ColunaKanban[] {
  const lista = [...colunas].sort((a, b) => a.ordem - b.ordem);
  const i = lista.findIndex((c) => c.id === id);
  const j = i + direcao;
  if (i < 0 || j < 0 || j >= lista.length) return lista;
  [lista[i], lista[j]] = [lista[j], lista[i]];
  return lista.map((c, k) => ({ ...c, ordem: k + 1 }));
}
