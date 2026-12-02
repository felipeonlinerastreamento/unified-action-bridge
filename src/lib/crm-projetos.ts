// CRM › Pós-venda › Projetos: regras puras do Kanban de implantação.

/** Dias completos desde a entrada na etapa (nunca negativo). */
export function diasNaEtapa(desde: string | null | undefined, agora: Date = new Date()): number {
  const t = desde ? Date.parse(desde) : NaN;
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.floor((agora.getTime() - t) / 86_400_000));
}

/** Fora do prazo quando a etapa tem prazo (dias) e o projeto está nela há mais tempo que isso. */
export function foraDoPrazo(desde: string | null | undefined, prazoDias: number | null | undefined, agora: Date = new Date()): boolean {
  const p = Number(prazoDias || 0);
  return p > 0 && diasNaEtapa(desde, agora) > p;
}

/** Mesmo critério da automação no banco (crm_eh_online360): "Online 360" com ou sem espaço. */
export function ehOnline360(...textos: (string | null | undefined)[]): boolean {
  return textos.some((t) => /online\s*360/i.test(t ?? ""));
}

/** Próxima etapa pela posição (null na última ou sem etapa). */
export function proximaEtapa<E extends { id: string; position: number }>(etapas: E[], atualId: string | null | undefined): E | null {
  const ord = [...etapas].sort((a, b) => a.position - b.position);
  const i = ord.findIndex((e) => e.id === atualId);
  if (i < 0) return ord[0] ?? null;
  return ord[i + 1] ?? null;
}

export type FiltrosProjeto = {
  busca: string;
  /** "" = todos, "none" = sem responsável. */
  ownerId: string;
  categoryId: string;
  /** "" = todos. */
  termometro?: string;
  campoData: "created_at" | "etapa_entered_at" | "previsao_entrega" | "concluido_em";
  de: string;
  ate: string;
  mostrarConcluidos: boolean;
};

type ProjetoFiltravel = {
  title: string; company_name?: string | null; contact_name?: string | null; produto?: string | null;
  owner_id?: string | null; responsaveis?: string[] | null; termometro?: string | null; category_id?: string | null; status: string;
  created_at?: string | null; etapa_entered_at?: string | null; previsao_entrega?: string | null; concluido_em?: string | null;
};

/** Dia (AAAA-MM-DD) em São Paulo de um timestamp ou data. */
export function diaSP(v: string | null | undefined): string {
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

export function filtrarProjetos<P extends ProjetoFiltravel>(lista: P[], f: FiltrosProjeto): P[] {
  const t = f.busca.trim().toLowerCase();
  return lista.filter((p) => {
    if (!f.mostrarConcluidos && p.status !== "ativo") return false;
    const env = [p.owner_id, ...(p.responsaveis ?? [])].filter(Boolean);
    if (f.ownerId === "none" ? env.length > 0 : f.ownerId && !env.includes(f.ownerId)) return false;
    if (f.termometro && p.termometro !== f.termometro) return false;
    if (f.categoryId && p.category_id !== f.categoryId) return false;
    if (f.de || f.ate) {
      const dia = diaSP(p[f.campoData] as string | null | undefined);
      if (!dia) return false;
      if (f.de && dia < f.de) return false;
      if (f.ate && dia > f.ate) return false;
    }
    if (!t) return true;
    return [p.title, p.company_name, p.contact_name, p.produto].some((x) => (x ?? "").toLowerCase().includes(t));
  });
}

export type Termometro = "frio" | "morno" | "quente";
export const TERMOMETROS: { key: Termometro; label: string; dica: string; cor: string }[] = [
  { key: "quente", label: "Quente", dica: "Alta chance: cliente engajado, prazo e escopo claros", cor: "bg-red-500/15 text-red-700 border-red-300" },
  { key: "morno", label: "Morno", dica: "Chance média: há pendências ou dúvidas do cliente", cor: "bg-amber-500/15 text-amber-700 border-amber-300" },
  { key: "frio", label: "Frio", dica: "Baixa chance: cliente parado ou sem retorno", cor: "bg-sky-500/15 text-sky-700 border-sky-300" },
];

export type Recorrencia = "unica" | "diaria" | "semanal" | "mensal";
export const RECORRENCIAS: { key: Recorrencia; label: string }[] = [
  { key: "unica", label: "Uma vez (data)" },
  { key: "diaria", label: "Diário" },
  { key: "semanal", label: "Semanal" },
  { key: "mensal", label: "Mensal" },
];

/** Mesma regra do banco (crm_lembrete_proxima): próxima ocorrência depois de `agora`. */
export function proximoLembrete(atual: Date, recorrencia: Recorrencia, agora: Date = new Date()): Date | null {
  if (recorrencia === "unica") return null;
  let n = new Date(atual);
  for (let i = 1; i <= 5000; i++) {
    if (recorrencia === "mensal") { n = new Date(atual); n.setMonth(n.getMonth() + i); }
    else n = new Date(n.getTime() + (recorrencia === "diaria" ? 1 : 7) * 86_400_000);
    if (n > agora) return n;
  }
  return null;
}

/** Envolvidos no projeto: responsável principal + responsáveis, sem repetir. */
export function envolvidos(p: { owner_id?: string | null; responsaveis?: string[] | null }): string[] {
  return [...new Set([p.owner_id, ...(p.responsaveis ?? [])].filter((x): x is string => !!x))];
}
