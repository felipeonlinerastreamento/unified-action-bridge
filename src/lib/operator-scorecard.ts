// Boletim individual e comparativo entre operadores (Relatórios › Desempenho).
// Regras puras: recebe os números por operador já calculados e devolve notas 0–100,
// nota composta com pesos, pontos fortes/a desenvolver e o quadrante volume × qualidade.

export type Dimensao = "velocidade" | "produtividade" | "qualidade" | "disciplina" | "negocio";
export type Formato = "duracao" | "numero" | "decimal" | "pct" | "nota";

export type MetricaId =
  | "tmpr" | "inicio" | "tma"
  | "resolvidos" | "porHora" | "mensagens" | "horas"
  | "csat" | "ces" | "reabertura"
  | "ociosidade" | "silencio"
  | "oportunidades" | "posvenda";

export type DefMetrica = {
  id: MetricaId;
  rotulo: string;
  dimensao: Dimensao;
  /** "menor" = quanto menor melhor. "neutra" = só informativa (não entra na nota). */
  sentido: "maior" | "menor" | "neutra";
  formato: Formato;
  sugestao: string;
  /** Legenda do "i": o que é e como é calculado, em linguagem do operador. */
  legenda: string;
};

export const DIMENSOES: { id: Dimensao; rotulo: string; legenda: string }[] = [
  { id: "velocidade", rotulo: "Velocidade", legenda: "Nota de 0 a 100 de quão rápido você responde e atende: média das notas de Primeira resposta, Tempo até começar e TMA." },
  { id: "produtividade", rotulo: "Produtividade", legenda: "Nota de 0 a 100 do volume de trabalho: média das notas de Finalizados, Finalizados por hora logada e Mensagens enviadas." },
  { id: "qualidade", rotulo: "Qualidade", legenda: "Nota de 0 a 100 da qualidade do atendimento: média das notas de Satisfação (CSAT), Esforço do cliente (CES) e Reabertura." },
  { id: "disciplina", rotulo: "Disciplina", legenda: "Nota de 0 a 100 de cuidado com a fila: média das notas de Chats ociosos e Abertos sem interação agora." },
  { id: "negocio", rotulo: "Negócio", legenda: "Nota de 0 a 100 da geração de negócio: média das notas de Oportunidades no CRM e Contatos de pós-venda." },
];

/** Legendas dos outros itens do boletim (nota, posição, quadrante, blocos). */
export const LEGENDAS_BOLETIM = {
  nota: "Nota composta de 0 a 100: média ponderada das notas por área (Velocidade 25%, Produtividade 25%, Qualidade 30%, Disciplina 20%, Negócio 0%, pesos ajustáveis pelo gestor). Cada métrica vale de 0 (pior da equipe) a 100 (melhor da equipe) no mesmo período.\nVerde: 70 ou mais · Amarelo: 40 a 69 · Vermelho: abaixo de 40.",
  posicao: "Sua colocação pela nota composta entre os colegas do mesmo setor que tiveram atendimentos no período.",
  quadrante: "Cruza volume (Finalizados) com qualidade (nota de Qualidade), usando a mediana da equipe como corte:\n• Referência: muito volume e boa qualidade\n• Pressa: muito volume, qualidade abaixo\n• Cuidadoso: boa qualidade, pouco volume\n• Atenção: pouco volume e qualidade abaixo",
  card: "Valor no período escolhido. A seta compara com a média do setor: ↑ verde = melhor que a média, ↓ vermelha = pior, — = igual.",
  fortes: "Até 3 métricas em que você está entre os melhores da equipe (nota 60 ou mais).",
  aDesenvolver: "Até 3 métricas em que você está entre os que mais precisam melhorar (nota 40 ou menos), com uma sugestão prática para cada uma.",
  evolucao: "Seus números semana a semana (a semana começa na segunda-feira): Finalizados, TMA em horas, TMPR (primeira resposta) em minutos e CSAT.",
  categorias: "Quantos chamados você finalizou em cada categoria e o seu tempo médio (TMA) comparado ao da equipe na mesma categoria. Seta ↑ verde = você foi mais rápido que a equipe.",
  horarios: "Quantidade de atendimentos que você finalizou em cada hora do dia, no período. Mostra seus horários de maior produção.",
} as const;

export const PESOS_PADRAO: Record<Dimensao, number> = {
  velocidade: 25, qualidade: 30, produtividade: 25, disciplina: 20, negocio: 0,
};

export const METRICAS: DefMetrica[] = [
  { id: "tmpr", rotulo: "Primeira resposta (TMPR)", dimensao: "velocidade", sentido: "menor", formato: "duracao",
    sugestao: "Revisar a fila no início de cada bloco de trabalho e usar respostas rápidas para o primeiro contato.",
    legenda: "Tempo médio entre a primeira mensagem do cliente e a sua primeira resposta no chat. Quanto menor, melhor." },
  { id: "inicio", rotulo: "Tempo até começar", dimensao: "velocidade", sentido: "menor", formato: "duracao",
    sugestao: "Assumir o atendimento logo ao receber; combinar uma meta de início com o gestor.",
    legenda: "Tempo médio entre a chegada do atendimento (chat ou chamado) e o momento em que você começou a atender. Quanto menor, melhor." },
  { id: "tma", rotulo: "Tempo médio de atendimento (TMA)", dimensao: "velocidade", sentido: "menor", formato: "duracao",
    sugestao: "Acompanhar com quem é referência nas mesmas categorias e revisar os casos mais longos.",
    legenda: "Tempo médio de atendimento: da abertura até a finalização de cada chat ou chamado que você finalizou. Quanto menor, melhor." },
  { id: "resolvidos", rotulo: "Finalizados", dimensao: "produtividade", sentido: "maior", formato: "numero",
    sugestao: "Verificar se a distribuição da fila está equilibrada e se há bloqueios que impedem finalizar.",
    legenda: "Quantidade de chats e chamados que você finalizou no período. Quanto maior, melhor." },
  { id: "porHora", rotulo: "Finalizados por hora logada", dimensao: "produtividade", sentido: "maior", formato: "decimal",
    sugestao: "Cruzar com os horários de pico e reduzir interrupções durante a jornada.",
    legenda: "Finalizados divididos pelas horas em que você ficou logado no sistema. Mostra o ritmo de trabalho. Quanto maior, melhor." },
  { id: "mensagens", rotulo: "Mensagens enviadas", dimensao: "produtividade", sentido: "maior", formato: "numero",
    sugestao: "Manter o cliente informado ao longo do atendimento, não só no início e no fim.",
    legenda: "Quantidade de mensagens que você enviou aos clientes no período (não conta notas internas). Quanto maior, melhor." },
  { id: "horas", rotulo: "Horas logadas", dimensao: "produtividade", sentido: "neutra", formato: "decimal", sugestao: "",
    legenda: "Total de horas em que você ficou logado no sistema no período. Só informativo: não entra na nota." },
  { id: "csat", rotulo: "Satisfação (CSAT)", dimensao: "qualidade", sentido: "maior", formato: "nota",
    sugestao: "Ouvir os atendimentos com nota baixa e treinar linguagem e confirmação de solução.",
    legenda: "Média das notas (1 a 3) que os clientes deram na pesquisa de satisfação dos atendimentos feitos por você. Quanto maior, melhor." },
  { id: "ces", rotulo: "Esforço do cliente (CES)", dimensao: "qualidade", sentido: "maior", formato: "nota",
    legenda: "Média da pergunta de 1 a 7 enviada depois do CSAT: quão fácil foi para o cliente resolver o que precisava (7 = muito fácil). Quanto maior, menos esforço para o cliente.",
    sugestao: "Resolver no primeiro contato, evitar pedir a mesma informação duas vezes e explicar o próximo passo com clareza." },
  { id: "reabertura", rotulo: "Reabertura", dimensao: "qualidade", sentido: "menor", formato: "pct",
    sugestao: "Confirmar com o cliente que o problema foi resolvido antes de finalizar.",
    legenda: "Percentual dos seus atendimentos que voltaram a ser abertos depois de finalizados (reabertos ÷ finalizados + reabertos). Quanto menor, melhor." },
  { id: "ociosidade", rotulo: "Chats ociosos", dimensao: "disciplina", sentido: "menor", formato: "pct",
    sugestao: "Evitar deixar o cliente sem resposta; usar lembretes e avisar quando houver espera.",
    legenda: "Percentual dos seus chats em que o cliente ficou mais de 10 minutos sem resposta em algum momento. Quanto menor, melhor." },
  { id: "silencio", rotulo: "Abertos sem interação agora", dimensao: "disciplina", sentido: "menor", formato: "numero",
    sugestao: "Fazer uma varredura diária dos atendimentos parados e dar retorno ao cliente.",
    legenda: "Quantos atendimentos seus estão abertos agora sem nenhuma interação há mais de 10 minutos. Quanto menor, melhor." },
  { id: "oportunidades", rotulo: "Oportunidades no CRM", dimensao: "negocio", sentido: "maior", formato: "numero",
    sugestao: "Registrar no CRM os pedidos de serviço e produto identificados nas conversas.",
    legenda: "Quantidade de oportunidades que você criou ou é responsável no CRM no período. Quanto maior, melhor." },
  { id: "posvenda", rotulo: "Contatos de pós-venda", dimensao: "negocio", sentido: "maior", formato: "numero",
    sugestao: "Cumprir a cadência de contatos da carteira de pós-venda.",
    legenda: "Quantidade de contatos de pós-venda que você registrou com clientes da carteira no período. Quanto maior, melhor." },
];

export const DEF = Object.fromEntries(METRICAS.map((m) => [m.id, m])) as Record<MetricaId, DefMetrica>;

export type ValoresOperador = {
  operatorId: string;
  operatorName: string;
  /** null = sem dado (não entra na média nem na nota). */
  valores: Partial<Record<MetricaId, number | null>>;
};

export type Boletim = ValoresOperador & {
  notas: Partial<Record<MetricaId, number>>;
  dimensoes: Partial<Record<Dimensao, number>>;
  nota: number | null;
  fortes: MetricaId[];
  aDesenvolver: MetricaId[];
  quadrante: Quadrante | null;
};

export type Quadrante = "Referência" | "Pressa" | "Cuidadoso" | "Atenção";

const temValor = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Média da equipe por métrica (só quem tem dado). */
export function mediaEquipe(ops: ValoresOperador[]): Partial<Record<MetricaId, number>> {
  const out: Partial<Record<MetricaId, number>> = {};
  for (const m of METRICAS) {
    const vs = ops.map((o) => o.valores[m.id]).filter(temValor);
    if (vs.length) out[m.id] = vs.reduce((a, b) => a + b, 0) / vs.length;
  }
  return out;
}

/**
 * Nota 0–100 de um valor dentro da equipe (posição relativa): 100 = melhor da equipe,
 * 0 = pior; empates dividem a posição. Com um único operador com dado, a nota é 50.
 */
export function notaRelativa(valor: number, todos: number[], sentido: "maior" | "menor"): number {
  const n = todos.length;
  if (n <= 1) return 50;
  let piores = 0, iguais = 0;
  for (const v of todos) {
    if (v === valor) iguais++;
    else if (sentido === "maior" ? v < valor : v > valor) piores++;
  }
  return Math.round(((piores + (iguais - 1) / 2) / (n - 1)) * 100);
}

/** Média ponderada das dimensões presentes (pesos renormalizados). */
export function notaComposta(dims: Partial<Record<Dimensao, number>>, pesos: Record<Dimensao, number>): number | null {
  let soma = 0, peso = 0;
  for (const d of DIMENSOES) {
    const v = dims[d.id];
    const p = Math.max(0, pesos[d.id] ?? 0);
    if (!temValor(v) || p === 0) continue;
    soma += v * p;
    peso += p;
  }
  return peso ? Math.round(soma / peso) : null;
}

export function mediana(vs: number[]): number {
  if (!vs.length) return 0;
  const s = [...vs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Monta o boletim de todos: notas por métrica, por dimensão, composta, destaques e quadrante. */
export function montarBoletins(ops: ValoresOperador[], pesos: Record<Dimensao, number> = PESOS_PADRAO): Boletim[] {
  const porMetrica = new Map<MetricaId, number[]>();
  for (const m of METRICAS) {
    if (m.sentido === "neutra") continue;
    porMetrica.set(m.id, ops.map((o) => o.valores[m.id]).filter(temValor));
  }
  const parcial = ops.map((o) => {
    const notas: Partial<Record<MetricaId, number>> = {};
    for (const m of METRICAS) {
      if (m.sentido === "neutra") continue;
      const v = o.valores[m.id];
      if (!temValor(v)) continue;
      notas[m.id] = notaRelativa(v, porMetrica.get(m.id)!, m.sentido);
    }
    const dimensoes: Partial<Record<Dimensao, number>> = {};
    for (const d of DIMENSOES) {
      const ns = METRICAS.filter((m) => m.dimensao === d.id).map((m) => notas[m.id]).filter(temValor);
      if (ns.length) dimensoes[d.id] = Math.round(ns.reduce((a, b) => a + b, 0) / ns.length);
    }
    // Destaques só fazem sentido com comparação (2+ operadores com o dado).
    const comparaveis = (Object.keys(notas) as MetricaId[]).filter((id) => (porMetrica.get(id)?.length ?? 0) >= 2);
    const ordenadas = comparaveis.sort((a, b) => notas[b]! - notas[a]!);
    const fortes = ordenadas.filter((id) => notas[id]! >= 60).slice(0, 3);
    const aDesenvolver = ordenadas.filter((id) => notas[id]! <= 40).reverse().slice(0, 3);
    return { ...o, notas, dimensoes, nota: notaComposta(dimensoes, pesos), fortes, aDesenvolver };
  });
  // Quadrante: volume (finalizados) × qualidade (nota da dimensão), cortes pela mediana.
  const vols = parcial.map((b) => b.valores.resolvidos).filter(temValor);
  const quals = parcial.map((b) => b.dimensoes.qualidade).filter(temValor);
  const mv = mediana(vols), mq = mediana(quals);
  return parcial.map((b) => {
    const v = b.valores.resolvidos, q = b.dimensoes.qualidade;
    let quadrante: Quadrante | null = null;
    if (temValor(v) && temValor(q) && vols.length >= 2) {
      const altoV = v >= mv, altaQ = q >= mq;
      quadrante = altoV && altaQ ? "Referência" : altoV ? "Pressa" : altaQ ? "Cuidadoso" : "Atenção";
    }
    return { ...b, quadrante };
  });
}

/**
 * Por que o operador caiu no quadrante: volume (finalizados) e nota de Qualidade
 * comparados com a mediana da equipe, que é o corte usado em `montarBoletins`.
 */
export function motivoQuadrante(b: Boletim, todos: Boletim[]): string | null {
  if (!b.quadrante) return null;
  const vols = todos.map((x) => x.valores.resolvidos).filter(temValor);
  const quals = todos.map((x) => x.dimensoes.qualidade).filter(temValor);
  const mv = mediana(vols), mq = mediana(quals);
  const v = b.valores.resolvidos ?? 0, q = b.dimensoes.qualidade ?? 0;
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));
  const volume = v >= mv ? `finalizou ${fmt(v)} (mediana da equipe ${fmt(mv)})` : `finalizou ${fmt(v)}, abaixo da mediana da equipe (${fmt(mv)})`;
  const qualidade = q >= mq ? `qualidade ${fmt(q)} (mediana ${fmt(mq)})` : `qualidade ${fmt(q)}, abaixo da mediana (${fmt(mq)})`;
  const resumo: Record<Quadrante, string> = {
    "Referência": "Muito volume e boa qualidade",
    "Pressa": "Muito volume, mas qualidade abaixo da equipe",
    "Cuidadoso": "Boa qualidade, mas volume abaixo da equipe",
    "Atenção": "Volume e qualidade abaixo da equipe",
  };
  return `${resumo[b.quadrante]}: ${volume} e ${qualidade}.`;
}

/** Horas logadas a partir das sessões de presença (fim = ended_at ou último sinal). */
export function horasLogadas(sessoes: { user_id: string; started_at: string; last_ping_at: string; ended_at: string | null }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessoes) {
    const ini = Date.parse(s.started_at);
    const fim = Date.parse(s.ended_at || s.last_ping_at);
    if (!Number.isFinite(ini) || !Number.isFinite(fim) || fim <= ini) continue;
    out.set(s.user_id, (out.get(s.user_id) ?? 0) + (fim - ini) / 3_600_000);
  }
  return out;
}

/** Semana (segunda-feira, AAAA-MM-DD) de uma data ISO, no fuso de São Paulo. */
export function semanaDe(iso: string): string {
  const d = new Date(new Date(iso).toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const dia = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dia);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatarValor(v: number | null | undefined, f: Formato): string {
  if (!temValor(v)) return "—";
  switch (f) {
    case "duracao": {
      const min = v / 60000;
      if (min < 1) return `${Math.round(v / 1000)}s`;
      if (min < 60) return `${Math.round(min)} min`;
      const h = min / 60;
      return h < 24 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} d`;
    }
    case "pct": return `${(v * 100).toFixed(0)}%`;
    case "nota": return v.toFixed(1);
    case "decimal": return v.toFixed(1);
    default: return String(Math.round(v));
  }
}

/** Diferença em relação à média já com o sinal de "melhor/pior" do sentido da métrica. */
export function comparacaoMedia(v: number | null | undefined, media: number | undefined, sentido: DefMetrica["sentido"]): "melhor" | "pior" | "igual" | null {
  if (!temValor(v) || !temValor(media) || sentido === "neutra") return null;
  if (media === 0 && v === 0) return "igual";
  const rel = media === 0 ? 1 : (v - media) / Math.abs(media);
  if (Math.abs(rel) < 0.05) return "igual";
  const maior = v > media;
  return (sentido === "maior") === maior ? "melhor" : "pior";
}

/** Dia (AAAA-MM-DD) de uma data ISO, no fuso de São Paulo. */
export function diaDe(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

export type Tendencia = { situacao: "melhorando" | "piorando" | "estavel" | "sem_dados"; variacao: number | null };

/**
 * Meu Desempenho: compara o operador com ele mesmo no período anterior de mesmo tamanho.
 * Variação abaixo de 5% conta como estável; métricas neutras não têm melhor/pior.
 */
export function tendenciaPeriodo(atual: number | null | undefined, anterior: number | null | undefined, sentido: DefMetrica["sentido"]): Tendencia {
  if (!temValor(atual) || !temValor(anterior)) return { situacao: "sem_dados", variacao: null };
  const variacao = anterior === 0 ? (atual === 0 ? 0 : null) : (atual - anterior) / Math.abs(anterior);
  const c = comparacaoMedia(atual, anterior, sentido);
  if (c === "melhor") return { situacao: "melhorando", variacao };
  if (c === "pior") return { situacao: "piorando", variacao };
  return { situacao: "estavel", variacao };
}

/** Período anterior de mesmo tamanho (datas AAAA-MM-DD, inclusivas). */
export function periodoAnterior(de: string, ate: string): { de: string; ate: string } {
  const dia = 86_400_000;
  const ini = Date.parse(`${de}T12:00:00Z`), fim = Date.parse(`${ate}T12:00:00Z`);
  const n = Math.round((fim - ini) / dia) + 1;
  const f = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { de: f(ini - n * dia), ate: f(ini - dia) };
}

export type SugestaoEvolucao = { id: string; tipo: "foco" | "atencao" | "manter"; titulo: string; texto: string };

/** Limites fixos (não dependem de outras pessoas) para sugerir atenção mesmo sem piora. */
const LIMITES_ATENCAO: { id: MetricaId; passou: (v: number) => boolean; motivo: string }[] = [
  { id: "tmpr", passou: (v) => v > 5 * 60_000, motivo: "sua primeira resposta passa de 5 minutos" },
  { id: "inicio", passou: (v) => v > 15 * 60_000, motivo: "você leva mais de 15 minutos para começar o atendimento" },
  { id: "csat", passou: (v) => v < 2.5, motivo: "a satisfação está abaixo de 2,5 (escala de 1 a 3)" },
  { id: "ces", passou: (v) => v < 5, motivo: "o esforço do cliente (CES) está abaixo de 5 (escala de 1 a 7)" },
  { id: "reabertura", passou: (v) => v > 0.1, motivo: "mais de 10% dos atendimentos voltaram a abrir" },
  { id: "ociosidade", passou: (v) => v > 0.2, motivo: "mais de 20% dos chats ficaram ociosos" },
  { id: "silencio", passou: (v) => v > 0, motivo: "há atendimentos abertos sem interação agora" },
];

/**
 * Sugestões para o próprio operador evoluir, sem comparar com outras pessoas:
 * 1) o que piorou em relação ao período anterior; 2) o que passou de um limite fixo;
 * 3) o que melhorou, para manter. Cada métrica aparece uma vez só.
 */
export function sugestoesEvolucao(atual: Partial<Record<MetricaId, number | null>> | null, anterior: Partial<Record<MetricaId, number | null>> | null): SugestaoEvolucao[] {
  if (!atual) return [];
  const out: SugestaoEvolucao[] = [];
  const usados = new Set<MetricaId>();
  const fmt = (id: MetricaId, v: number | null | undefined) => formatarValor(v, DEF[id].formato);
  for (const m of METRICAS) {
    if (m.sentido === "neutra" || !m.sugestao) continue;
    const t = tendenciaPeriodo(atual[m.id], anterior?.[m.id], m.sentido);
    if (t.situacao === "piorando") {
      out.push({ id: m.id, tipo: "foco", titulo: m.rotulo, texto: `Foi de ${fmt(m.id, anterior?.[m.id])} para ${fmt(m.id, atual[m.id])}. ${m.sugestao}` });
      usados.add(m.id);
    }
  }
  for (const l of LIMITES_ATENCAO) {
    const v = atual[l.id];
    if (usados.has(l.id) || !temValor(v) || !l.passou(v)) continue;
    out.push({ id: l.id, tipo: "atencao", titulo: DEF[l.id].rotulo, texto: `Atenção: ${l.motivo} (${fmt(l.id, v)}). ${DEF[l.id].sugestao}` });
    usados.add(l.id);
  }
  for (const m of METRICAS) {
    if (usados.has(m.id) || m.sentido === "neutra") continue;
    const t = tendenciaPeriodo(atual[m.id], anterior?.[m.id], m.sentido);
    if (t.situacao === "melhorando") out.push({ id: m.id, tipo: "manter", titulo: m.rotulo, texto: `Melhorou: ${fmt(m.id, anterior?.[m.id])} → ${fmt(m.id, atual[m.id])}. Continue assim.` });
  }
  return out;
}
