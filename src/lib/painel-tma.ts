// Painel TV: tempo médio de atendimento (TMA) do dia por hora, comparado com a meta (15 min).
// TMA de um atendimento = fechamento − abertura (chamados finalizados hoje). Regras testadas em painel-tma.test.ts.

export const META_TMA_MIN = 15;

export interface FechadoHoje {
  created_at: string;
  closed_at: string;
}

export interface BarraTma {
  hora: number;
  rotulo: string;
  media: number | null;
  qtd: number;
}

export interface ResumoTma {
  media: number;
  qtd: number;
  dentroDaMeta: number;
  /** % dos atendimentos de hoje com TMA até a meta. */
  pctNaMeta: number;
  barras: BarraTma[];
}

/** Duração em minutos (descarta negativos e mais de 24 h, como o restante do painel). */
export function duracaoMin(f: FechadoHoje): number | null {
  const d = (new Date(f.closed_at).getTime() - new Date(f.created_at).getTime()) / 60000;
  return Number.isFinite(d) && d >= 0 && d < 24 * 60 ? d : null;
}

function horaEmSaoPaulo(iso: string): number {
  const h = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date(iso));
  return Number(h) % 24;
}

/**
 * Resumo do dia e uma barra por hora (pela hora do fechamento, horário de Brasília), da primeira hora
 * com atendimento (no máximo às 7h) até a hora atual.
 */
export function resumoTma(fechados: FechadoHoje[], agora: Date, meta = META_TMA_MIN): ResumoTma {
  const porHora = new Map<number, number[]>();
  const todas: number[] = [];
  for (const f of fechados) {
    const d = duracaoMin(f);
    if (d === null) continue;
    todas.push(d);
    const h = horaEmSaoPaulo(f.closed_at);
    const lista = porHora.get(h) ?? [];
    lista.push(d);
    porHora.set(h, lista);
  }
  const horaAgora = horaEmSaoPaulo(agora.toISOString());
  const primeira = Math.min(7, ...porHora.keys(), horaAgora);
  const ultima = Math.max(horaAgora, ...porHora.keys());
  const barras: BarraTma[] = [];
  for (let h = primeira; h <= ultima; h++) {
    const lista = porHora.get(h) ?? [];
    barras.push({
      hora: h,
      rotulo: `${String(h).padStart(2, "0")}h`,
      media: lista.length ? lista.reduce((a, b) => a + b, 0) / lista.length : null,
      qtd: lista.length,
    });
  }
  const dentroDaMeta = todas.filter((d) => d <= meta).length;
  return {
    media: todas.length ? todas.reduce((a, b) => a + b, 0) / todas.length : 0,
    qtd: todas.length,
    dentroDaMeta,
    pctNaMeta: todas.length ? Math.round((dentroDaMeta / todas.length) * 100) : 0,
    barras,
  };
}
