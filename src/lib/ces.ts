// CES (pontuação de esforço do cliente), perguntado depois do CSAT (migração 0140).

/** Lê a nota de 1 a 7 no começo da resposta ("6", "6 obrigado", "nota 6"); senão, null. */
export function lerNotaCes(texto: string | null | undefined): number | null {
  const t = String(texto ?? "").trim();
  const m = t.match(/^([1-7])(?:\s|[.,!]|$)/) || t.match(/^nota\s*([1-7])(?:\s|[.,!]|$)/i);
  return m ? Number(m[1]) : null;
}

export const ROTULO_CES: Record<number, string> = {
  1: "Muito difícil", 2: "Difícil", 3: "Um pouco difícil", 4: "Neutro", 5: "Um pouco fácil", 6: "Fácil", 7: "Muito fácil",
};

/** Média e distribuição do CES (só respostas com nota). Fácil = 5 a 7; difícil = 1 a 3. */
export function resumoCes(linhas: { ces_score?: number | null }[]) {
  const notas = linhas.map((l) => l.ces_score).filter((n): n is number => typeof n === "number" && n >= 1 && n <= 7);
  const total = notas.length;
  const media = total ? notas.reduce((a, b) => a + b, 0) / total : null;
  const faceis = notas.filter((n) => n >= 5).length;
  const dificeis = notas.filter((n) => n <= 3).length;
  return { total, media, pctFacil: total ? faceis / total : null, pctDificil: total ? dificeis / total : null };
}
