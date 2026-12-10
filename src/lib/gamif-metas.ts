// Gamificação › Metas opcionais (migração 0139): o colaborador escolhe uma meta do cardápio,
// aceita e tem prazo. Regras puras de resultado e do texto das regras.

export type IndicadorMeta = {
  id: string;
  rotulo: string;
  unidade: string;
  /** maior = quanto mais, melhor; menor = quanto menos, melhor (ex.: tempo de resposta). */
  sentido: "maior" | "menor";
  grupo: "Atendimento" | "Qualidade" | "Contribuições" | "Negócio";
};

export const INDICADORES_META: IndicadorMeta[] = [
  { id: "resolvidos", rotulo: "Atendimentos finalizados", unidade: "atendimentos", sentido: "maior", grupo: "Atendimento" },
  { id: "tmpr", rotulo: "Primeira resposta (média)", unidade: "minutos", sentido: "menor", grupo: "Atendimento" },
  { id: "tma", rotulo: "Tempo médio de atendimento", unidade: "horas", sentido: "menor", grupo: "Atendimento" },
  { id: "csat", rotulo: "Satisfação do cliente (CSAT)", unidade: "nota", sentido: "maior", grupo: "Qualidade" },
  { id: "reabertura", rotulo: "Reabertura de atendimentos", unidade: "%", sentido: "menor", grupo: "Qualidade" },
  { id: "ociosidade", rotulo: "Chats ociosos", unidade: "%", sentido: "menor", grupo: "Qualidade" },
  { id: "contrib_robo", rotulo: "Ajustes no robô de atendimento", unidade: "ajustes", sentido: "maior", grupo: "Contribuições" },
  { id: "contrib_cadastro", rotulo: "Cadastros de clientes atualizados", unidade: "cadastros", sentido: "maior", grupo: "Contribuições" },
  { id: "contrib_assistente", rotulo: "Instruções no assistente de IA", unidade: "instruções", sentido: "maior", grupo: "Contribuições" },
  { id: "oportunidades", rotulo: "Oportunidades no CRM", unidade: "oportunidades", sentido: "maior", grupo: "Negócio" },
  { id: "posvenda", rotulo: "Contatos de pós-venda", unidade: "contatos", sentido: "maior", grupo: "Negócio" },
];

export const indicadorMeta = (id: string) => INDICADORES_META.find((i) => i.id === id);

export type RegraMeta = {
  indicador: string;
  alvo: number;
  recompensa_moedas: number;
  recompensa_xp: number;
  parcial_minimo_pct: number | null;
  penalidade_moedas: number;
  penalidade_abaixo_pct: number;
};

export type ResultadoMeta = {
  percentual: number;           // 0–100 (limitado a 100)
  situacao: "atingida" | "parcial" | "nao_atingida";
  moedas: number;               // negativo = desconto
  xp: number;
};

/** Percentual atingido: para "menor é melhor", atingir o alvo ou ficar abaixo dele é 100%. */
export function percentualMeta(regra: Pick<RegraMeta, "indicador" | "alvo">, valor: number | null | undefined): number {
  const ind = indicadorMeta(regra.indicador);
  if (valor == null || !Number.isFinite(valor) || regra.alvo <= 0) return 0;
  const p = ind?.sentido === "menor" ? (valor <= 0 ? 100 : (regra.alvo / valor) * 100) : (valor / regra.alvo) * 100;
  return Math.max(0, Math.min(100, Math.round(p)));
}

/**
 * Resultado ao vencer o prazo:
 * - 100%: recompensa cheia (moedas e XP);
 * - entre o mínimo parcial e 100%: recompensa proporcional ao percentual (arredondada para baixo);
 * - abaixo do piso da penalidade: desconta as moedas de penalidade (o XP nunca é retirado);
 * - entre o piso e o mínimo parcial: nada.
 * `saldo` (opcional) limita o desconto para o saldo não ficar negativo.
 */
export function resultadoMeta(regra: RegraMeta, valor: number | null | undefined, saldo?: number | null): ResultadoMeta {
  const percentual = percentualMeta(regra, valor);
  if (percentual >= 100) return { percentual, situacao: "atingida", moedas: regra.recompensa_moedas, xp: regra.recompensa_xp };
  if (regra.parcial_minimo_pct != null && percentual >= regra.parcial_minimo_pct) {
    return {
      percentual, situacao: "parcial",
      moedas: Math.floor((regra.recompensa_moedas * percentual) / 100),
      xp: Math.floor((regra.recompensa_xp * percentual) / 100),
    };
  }
  let moedas = 0;
  if (regra.penalidade_moedas > 0 && percentual < regra.penalidade_abaixo_pct) {
    moedas = -regra.penalidade_moedas;
    if (saldo != null) moedas = -Math.min(regra.penalidade_moedas, Math.max(0, saldo));
  }
  return { percentual, situacao: "nao_atingida", moedas, xp: 0 };
}

/** Texto das regras mostrado ao gestor (e, depois, ao colaborador antes de aceitar). */
export function textoRegrasMeta(regra: RegraMeta & { prazo_dias: number }): string[] {
  const ind = indicadorMeta(regra.indicador);
  const alvo = `${regra.alvo} ${ind?.unidade ?? ""}`.trim();
  const linhas = [
    ind?.sentido === "menor"
      ? `Meta: ficar em até ${alvo} em ${ind?.rotulo.toLowerCase()} nos próximos ${regra.prazo_dias} dia(s).`
      : `Meta: chegar a ${alvo} em ${(ind?.rotulo ?? regra.indicador).toLowerCase()} nos próximos ${regra.prazo_dias} dia(s).`,
    `Atingiu 100%: ganha ${regra.recompensa_moedas} moedas e ${regra.recompensa_xp} XP.`,
  ];
  if (regra.parcial_minimo_pct != null) linhas.push(`De ${regra.parcial_minimo_pct}% a 99%: ganha a parte proporcional (ex.: 90% = ${Math.floor(regra.recompensa_moedas * 0.9)} moedas).`);
  if (regra.penalidade_moedas > 0) linhas.push(`Abaixo de ${regra.penalidade_abaixo_pct}%: perde ${regra.penalidade_moedas} moedas (nunca deixa o saldo negativo; XP não é retirado).`);
  else linhas.push("Se não atingir: não perde nada.");
  return linhas;
}

/** Validação do cadastro da opção (tela de configuração). */
export function validarOpcaoMeta(o: Partial<RegraMeta & { titulo: string; prazo_dias: number }>): string | null {
  if (!o.titulo || o.titulo.trim().length < 3) return "Dê um título à meta.";
  if (!o.indicador || !indicadorMeta(o.indicador)) return "Escolha o indicador.";
  if (!(Number(o.alvo) > 0)) return "Informe o alvo (maior que zero).";
  if (!(Number(o.prazo_dias) >= 1 && Number(o.prazo_dias) <= 90)) return "O prazo deve ser de 1 a 90 dias.";
  if ((o.recompensa_moedas ?? 0) <= 0 && (o.recompensa_xp ?? 0) <= 0) return "Defina a recompensa em moedas ou XP.";
  if (o.parcial_minimo_pct != null && (o.parcial_minimo_pct < 1 || o.parcial_minimo_pct > 99)) return "O mínimo da recompensa parcial deve ser de 1% a 99%.";
  if ((o.penalidade_moedas ?? 0) > 0) {
    const piso = o.penalidade_abaixo_pct ?? 0;
    if (piso < 1 || piso > 100) return "O piso da penalidade deve ser de 1% a 100%.";
    if (o.parcial_minimo_pct != null && piso > o.parcial_minimo_pct) return "O piso da penalidade não pode ser maior que o mínimo da recompensa parcial.";
    if ((o.penalidade_moedas ?? 0) > (o.recompensa_moedas ?? 0)) return "A penalidade não pode ser maior que a recompensa em moedas.";
  }
  return null;
}
