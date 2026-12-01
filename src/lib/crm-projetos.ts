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
