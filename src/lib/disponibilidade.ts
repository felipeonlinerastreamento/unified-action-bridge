// Estoque › Disponibilidade Física: situações, transições permitidas e agrupamentos (regras puras, testadas).
export type Situacao = "entregue_base" | "em_manutencao" | "disponivel" | "reservado" | "com_tecnico" | "instalado" | "descarte";

export const SITUACOES: { key: Situacao; label: string; cor: string }[] = [
  { key: "entregue_base", label: "Entregue na base", cor: "bg-amber-100 text-amber-800 border-amber-300" },
  { key: "em_manutencao", label: "Em manutenção", cor: "bg-orange-100 text-orange-800 border-orange-300" },
  { key: "disponivel", label: "Disponível", cor: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  { key: "reservado", label: "Reservado", cor: "bg-blue-100 text-blue-800 border-blue-300" },
  { key: "com_tecnico", label: "Com o técnico", cor: "bg-violet-100 text-violet-800 border-violet-300" },
  { key: "instalado", label: "Instalado", cor: "bg-slate-100 text-slate-700 border-slate-300" },
  { key: "descarte", label: "Descarte", cor: "bg-rose-100 text-rose-800 border-rose-300" },
];
export const rotuloSituacao = (s: string) => SITUACOES.find((x) => x.key === s)?.label ?? s;

/** Próximas situações permitidas. O que volta do campo passa obrigatoriamente pela manutenção antes de liberar. */
export const TRANSICOES: Record<Situacao, Situacao[]> = {
  entregue_base: ["em_manutencao", "descarte"],
  em_manutencao: ["disponivel", "descarte"],
  disponivel: ["reservado", "com_tecnico", "em_manutencao", "descarte"],
  reservado: ["disponivel", "com_tecnico", "instalado"],
  com_tecnico: ["instalado", "entregue_base", "disponivel"],
  instalado: ["entregue_base"],
  descarte: ["em_manutencao"],
};

export function podeMudar(de: Situacao, para: Situacao): boolean {
  return TRANSICOES[de]?.includes(para) ?? false;
}

/** Motivo para não liberar (ficar Disponível): o chip é obrigatório. */
export function bloqueioLiberacao(chip: string | null | undefined): string | null {
  return String(chip ?? "").replace(/\D/g, "").length >= 8 ? null : "Vincule um chip ao equipamento antes de liberar.";
}

export function diasDesde(iso: string, agora = new Date()): number {
  return Math.max(0, Math.floor((agora.getTime() - new Date(iso).getTime()) / 86_400_000));
}

/** Identificador comparável (série/IMEI sem zeros à esquerda e sem pontuação). */
export function chaveSerie(s: unknown): string {
  return String(s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^0+(?=\d)/, "");
}

/** Resumo por modelo: quantos em cada situação (sem contar instalados). */
export function resumoPorModelo(itens: { modelo: string | null; situacao: Situacao }[]) {
  const m = new Map<string, Record<Situacao, number>>();
  for (const i of itens) {
    if (i.situacao === "instalado") continue;
    const k = i.modelo || "Sem modelo";
    const r = m.get(k) ?? { entregue_base: 0, em_manutencao: 0, disponivel: 0, reservado: 0, com_tecnico: 0, instalado: 0, descarte: 0 };
    r[i.situacao]++;
    m.set(k, r);
  }
  return [...m.entries()].map(([modelo, n]) => ({ modelo, ...n })).sort((a, b) => b.disponivel - a.disponivel || a.modelo.localeCompare(b.modelo));
}

/** Limites (UTC) de um dia de São Paulo, para consultar eventos daquele dia. */
export function limitesDiaSP(dia: string): { de: string; ate: string } {
  const ini = new Date(`${dia}T00:00:00-03:00`);
  return { de: ini.toISOString(), ate: new Date(ini.getTime() + 86_400_000).toISOString() };
}

/** Dia (AAAA-MM-DD) somando dias, sem depender do fuso do navegador. */
export function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export type EventoLiberacao = {
  serie: string;
  created_at: string;
  user_nome: string | null;
  modelo?: string | null;
  /** "estoque": passou para Disponível na Disponibilidade Física; "chamado": item liberado para um chamado. */
  tipo?: "estoque" | "chamado";
  protocolo?: number | string | null;
  quantidade?: number;
};

/** Item de chamado liberado pelo Laboratório (ticket_liberacao_items), já com nome e séries reservadas. */
export type LiberacaoChamado = {
  id: string;
  item_name: string | null;
  quantity: number | null;
  liberado_at: string;
  liberado_por: string | null;
  protocolo: number | string | null;
  series: string[];
};

/** Liberações de chamado no formato da lista de liberados do dia (uma linha por item). */
export function eventosDeChamado(itens: LiberacaoChamado[]): EventoLiberacao[] {
  return itens.map((i) => ({
    serie: i.series.join(", "),
    created_at: i.liberado_at,
    user_nome: i.liberado_por,
    modelo: i.item_name,
    tipo: "chamado" as const,
    protocolo: i.protocolo,
    quantidade: Math.max(1, Number(i.quantity) || 1),
  }));
}

/** Totais do dia: unidades liberadas para chamados e equipamentos que ficaram Disponíveis no estoque. */
export function totaisLiberados(eventos: EventoLiberacao[]) {
  let chamados = 0;
  let estoque = 0;
  for (const e of eventos) {
    if (e.tipo === "chamado") chamados += Math.max(1, Number(e.quantidade) || 1);
    else estoque++;
  }
  return { chamados, estoque, total: chamados + estoque };
}

/** Liberados no dia agrupados por operador (mais liberações primeiro; dentro, por horário). */
export function liberadosPorOperador(eventos: EventoLiberacao[]) {
  const m = new Map<string, EventoLiberacao[]>();
  for (const e of eventos) {
    const k = String(e.user_nome || "").trim() || "Sem operador";
    m.set(k, [...(m.get(k) ?? []), e]);
  }
  return [...m.entries()]
    .map(([operador, itens]) => ({ operador, itens: [...itens].sort((a, b) => a.created_at.localeCompare(b.created_at)) }))
    .sort((a, b) => b.itens.length - a.itens.length || a.operador.localeCompare(b.operador));
}

/** Situações em que o equipamento está fisicamente na base (não com técnico nem instalado). */
export const SITUACOES_NA_BASE: Situacao[] = ["entregue_base", "em_manutencao", "disponivel", "reservado", "descarte"];

/**
 * Técnico a mostrar no estoque: o GSystem continua com o técnico depois que ele devolve o
 * equipamento no Seu Instalador; se a Disponibilidade Física diz que está na base, não há técnico.
 */
export function tecnicoNoEstoque<T>(tecnicoGsystem: T | null | undefined, situacaoFisica: string | null | undefined): T | null {
  if (situacaoFisica && (SITUACOES_NA_BASE as string[]).includes(situacaoFisica)) return null;
  return tecnicoGsystem ?? null;
}
