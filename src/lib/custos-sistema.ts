/**
 * Regras puras do relatório de custos do sistema (Relatórios › Custos do sistema) e do limite
 * mensal de IA. Sem rede: o servidor carrega os dados e chama estas funções. Testado em
 * custos-sistema.test.ts.
 *
 * - Custo de IA vem dos tokens gravados em ai_usage_logs (cada chamada de iaChat, iaTexto,
 *   iaComFerramentas e do assistente), multiplicados pelo preço do modelo. O preço fica numa
 *   tabela padrão daqui, que custos_config.precos_ia pode sobrescrever, então corrigir um preço
 *   corrige também os meses passados.
 * - Transcrição de áudio conta minutos (estimados pelo tamanho do arquivo) × preço por hora.
 * - Demais integrações: valor pago no Financeiro (busca pelo nome do fornecedor) ou valor
 *   mensal informado à mão.
 */

/** Preço em dólar por milhão de tokens. */
export type PrecoModelo = { entrada: number; saida: number };

/**
 * Preços da API da Anthropic (USD por milhão de tokens, tabela de 03/11/2026). O Haiku 5.5
 * cobra mais acima de 100 mil tokens de entrada por pedido; as chamadas do sistema ficam bem
 * abaixo disso, então vale o preço normal.
 */
export const PRECOS_IA_PADRAO: Record<string, PrecoModelo> = {
  "claude-haiku-5-5": { entrada: 0.1, saida: 0.5 },
  "claude-sonnet-5-5": { entrada: 2, saida: 10 },
  "claude-sonnet-5": { entrada: 2, saida: 10 },
  "claude-opus-5-5": { entrada: 4, saida: 20 },
  "claude-opus-5": { entrada: 5, saida: 25 },
  "claude-haiku-4-5": { entrada: 1, saida: 5 },
  "claude-sonnet-4-6": { entrada: 3, saida: 15 },
  // Revisão de materiais (28/12/2026): ChatGPT direto na OpenAI e Muse pela OpenRouter (preço da página do modelo).
  "gpt-5": { entrada: 1.25, saida: 10 },
  "meta/muse-spark-1.3": { entrada: 1.25, saida: 4.25 },
  "muse-spark-1.3": { entrada: 1.25, saida: 4.25 },
};

/** Nome legível de cada recurso que chama a IA (o campo feature de ai_usage_logs). */
export const ROTULO_RECURSO: Record<string, string> = {
  chat: "IA supervisor (Central)",
  analyze: "Assistente IA (configuração)",
  whisper: "Sussurro IA",
  "relatorio-resumo": "Relatórios › Resumo IA",
  "teste-rota": "Teste do assistente",
  robo_agente: "Robô de atendimento",
  robo_catalogo: "Robô (respostas do catálogo)",
  robo_aprendizado: "Robô (aprendizado)",
  zapi_bot: "Robô do fluxo WhatsApp",
  frase_do_dia: "Frase do dia",
  daily_quote: "Frase do dia",
  gestor_ia: "Gestor IA",
  financeiro_comprovante: "Financeiro (leitura de comprovante)",
  financeiro_email: "Financeiro (notas por e-mail)",
  gamificacao: "Gamificação",
  resumo_ia: "Resumo IA",
  posvenda_reunioes: "Pós-venda (reuniões)",
  auditoria_qualidade: "Auditoria de qualidade",
  oportunidades_ia: "Oportunidades pela IA",
  transcricao: "Transcrição de áudio",
  revisao_materiais: "Revisão de materiais",
  revisao_materiais_conversa: "Revisão de materiais (conversa)",
  revisao_materiais_sala: "Revisão de materiais (salas)",
  revisao_materiais_manus: "Revisão de materiais (Manus, em créditos: sem US$)",
  outros: "Outros",
};

export function rotuloRecurso(feature: string | null | undefined): string {
  const f = String(feature || "outros");
  return ROTULO_RECURSO[f] ?? f;
}

/** Preço do modelo: o configurado vence o padrão; sem preço conhecido devolve null. */
export function precoDoModelo(
  modelo: string,
  sobrescritos: Record<string, Partial<PrecoModelo>> | null | undefined,
): PrecoModelo | null {
  const m = String(modelo || "").trim();
  const s = sobrescritos?.[m];
  if (s && Number.isFinite(Number(s.entrada)) && Number.isFinite(Number(s.saida))) {
    return { entrada: Number(s.entrada), saida: Number(s.saida) };
  }
  return PRECOS_IA_PADRAO[m] ?? null;
}

/** Custo em dólar de uma quantidade de tokens; null quando o modelo não tem preço. */
export function custoTokensUsd(
  modelo: string,
  entrada: number,
  saida: number,
  sobrescritos?: Record<string, Partial<PrecoModelo>> | null,
): number | null {
  const p = precoDoModelo(modelo, sobrescritos);
  if (!p) return null;
  return (Math.max(0, entrada) * p.entrada + Math.max(0, saida) * p.saida) / 1_000_000;
}

/** "2026-12" no fuso de Brasília (o mês da fatura, para o limite e o relatório). */
export function mesDe(d: Date | string): string {
  const data = typeof d === "string" ? new Date(d) : d;
  const sp = new Date(data.getTime() - 3 * 60 * 60 * 1000);
  return `${sp.getUTCFullYear()}-${String(sp.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Início do mês (Brasília) em ISO UTC, para filtrar created_at. */
export function inicioDoMesIso(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, 1, 3, 0, 0)).toISOString();
}

/** Os últimos n meses, do mais antigo ao atual. */
export function ultimosMeses(n: number, agora: Date = new Date()): string[] {
  const atual = mesDe(agora);
  const [a, m] = atual.split("-").map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(a, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/** Linha de uso agregada (por mês, recurso e modelo). */
export type UsoAgregado = { mes: string; feature: string; model: string; chamadas: number; entrada: number; saida: number };

export type CustoIaLinha = UsoAgregado & { usd: number | null };

/** Aplica o preço em cada linha agregada. */
export function precificarUso<T extends UsoAgregado>(linhas: T[], sobrescritos?: Record<string, Partial<PrecoModelo>> | null): (T & { usd: number | null })[] {
  return linhas.map((l) => ({ ...l, usd: custoTokensUsd(l.model, l.entrada, l.saida, sobrescritos) }));
}

/** Soma em dólar (linhas sem preço ficam de fora) e quantos modelos ficaram sem preço. */
export function somarUsd(linhas: CustoIaLinha[]): { usd: number; semPreco: string[] } {
  let usd = 0;
  const semPreco = new Set<string>();
  for (const l of linhas) {
    if (l.usd == null) {
      if (l.entrada + l.saida > 0) semPreco.add(l.model || "(sem modelo)");
    } else usd += l.usd;
  }
  return { usd, semPreco: [...semPreco] };
}

/** Projeção linear do mês: gasto até agora ÷ dias corridos × dias do mês. */
export function projecaoDoMes(gastoAteAgora: number, agora: Date = new Date()): number {
  const mes = mesDe(agora);
  const [a, m] = mes.split("-").map(Number);
  const diasNoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const inicio = new Date(inicioDoMesIso(mes)).getTime();
  const diasCorridos = Math.max((agora.getTime() - inicio) / 86_400_000, 1);
  return (gastoAteAgora / diasCorridos) * diasNoMes;
}

/** Variação do mês atual (projetado) contra a média dos meses anteriores com gasto. */
export function tendencia(projetadoAtual: number, anteriores: number[]): { mediaAnterior: number | null; variacaoPct: number | null } {
  const com = anteriores.filter((v) => v > 0);
  if (!com.length) return { mediaAnterior: null, variacaoPct: null };
  const media = com.reduce((s, v) => s + v, 0) / com.length;
  return { mediaAnterior: media, variacaoPct: media > 0 ? ((projetadoAtual - media) / media) * 100 : null };
}

export type AcaoNoLimite = "avisar" | "pausar";

export type ConfigLimite = {
  limiteUsd: number | null;
  avisoPct: number;
  acao: AcaoNoLimite;
};

export type SituacaoLimite = {
  nivel: "sem_limite" | "ok" | "aviso" | "limite";
  pct: number | null;
  /** true quando as chamadas de IA devem ser recusadas. */
  bloqueia: boolean;
};

/** Situação do gasto do mês contra o limite configurado. */
export function situacaoLimite(gastoUsd: number, cfg: ConfigLimite): SituacaoLimite {
  const limite = cfg.limiteUsd;
  if (limite == null || !(limite > 0)) return { nivel: "sem_limite", pct: null, bloqueia: false };
  const pct = (gastoUsd / limite) * 100;
  if (pct >= 100) return { nivel: "limite", pct, bloqueia: cfg.acao === "pausar" };
  const aviso = Math.min(Math.max(cfg.avisoPct || 80, 1), 100);
  if (pct >= aviso) return { nivel: "aviso", pct, bloqueia: false };
  return { nivel: "ok", pct, bloqueia: false };
}

/** Qual aviso ainda falta mandar neste mês (cada um vai uma vez por mês). */
export function avisoPendente(
  situacao: SituacaoLimite,
  mes: string,
  enviados: Record<string, { aviso?: string; limite?: string }> | null | undefined,
): "aviso" | "limite" | null {
  const doMes = enviados?.[mes] ?? {};
  if (situacao.nivel === "limite" && !doMes.limite) return "limite";
  if (situacao.nivel === "aviso" && !doMes.aviso && !doMes.limite) return "aviso";
  return null;
}

export function textoAviso(tipo: "aviso" | "limite", gastoUsd: number, cfg: ConfigLimite): { titulo: string; mensagem: string } {
  const g = formatarUsd(gastoUsd);
  const l = formatarUsd(cfg.limiteUsd ?? 0);
  if (tipo === "limite") {
    return {
      titulo: "Limite de IA do mês atingido",
      mensagem: cfg.acao === "pausar"
        ? `O gasto de IA chegou a ${g} (limite ${l}). As chamadas de IA estão pausadas até o mês virar ou o limite subir; o robô passa as conversas para a equipe.`
        : `O gasto de IA chegou a ${g} (limite ${l}). A IA segue funcionando porque o limite está só para avisar.`,
    };
  }
  return {
    titulo: "Gasto de IA perto do limite",
    mensagem: `O gasto de IA do mês está em ${g}, ${Math.round((gastoUsd / (cfg.limiteUsd || 1)) * 100)}% do limite de ${l}.`,
  };
}

export function formatarUsd(v: number): string {
  return `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatarBrl(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Mensagem de erro que as telas mostram quando a IA está pausada pelo limite. */
export const ERRO_LIMITE_IA = "Limite mensal de IA atingido: as chamadas de IA estão pausadas (Relatórios › Custos do sistema).";

/**
 * Minutos de áudio estimados pelo tamanho do arquivo. O áudio do WhatsApp (ogg/opus) fica perto
 * de 2 KB por segundo; mp3/m4a perto de 16 KB por segundo. É estimativa: serve para acompanhar a
 * tendência, não para conferir a fatura ao centavo.
 */
export function minutosEstimadosAudio(bytes: number, tipo: string): number {
  const porSegundo = /mpeg|mp3|mp4|m4a|wav/i.test(tipo) ? 16_000 : 2_000;
  return Math.max(bytes, 0) / porSegundo / 60;
}

// ---------------------------------------------------------------- integrações com valor fixo/pago

export type OrigemItem = "ia" | "transcricao" | "financeiro" | "manual";

export type ItemCusto = {
  id: string;
  nome: string;
  categoria: string;
  origem: OrigemItem;
  valor_mensal: number | null;
  moeda: "BRL" | "USD";
  busca_financeiro: string | null;
  ativo: boolean;
};

export type LancamentoPago = { contraparte: string | null; descricao: string | null; valor: number; mes: string };

/** Normaliza para busca: minúsculas, sem acento, só letras e números. */
export function chaveBusca(s: string | null | undefined): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** O lançamento é desse fornecedor? Qualquer um dos termos (separados por ;) no nome ou na descrição. */
export function lancamentoCasa(l: Pick<LancamentoPago, "contraparte" | "descricao">, busca: string | null | undefined): boolean {
  const termos = String(busca || "").split(";").map(chaveBusca).filter(Boolean);
  if (!termos.length) return false;
  const alvo = ` ${chaveBusca(l.contraparte)} ${chaveBusca(l.descricao)} `;
  return termos.some((t) => alvo.includes(` ${t} `) || alvo.includes(` ${t}`));
}

export type ValorMes = { valor: number | null; origem: "medido" | "financeiro" | "informado" | "sem_valor" };

/**
 * Valor em reais de um item em cada mês.
 * - ia/transcricao: dólar medido × cotação (vem de fora em custoMedidoUsdPorMes);
 * - financeiro: soma do que casou no Financeiro; sem lançamento no mês cai no valor informado;
 * - manual: valor mensal informado (convertido se em dólar).
 */
export function valoresDoItem(
  item: ItemCusto,
  meses: string[],
  cotacao: number,
  lancamentos: LancamentoPago[],
  custoMedidoUsdPorMes: Record<string, number>,
): Record<string, ValorMes> {
  const out: Record<string, ValorMes> = {};
  const informado = item.valor_mensal == null ? null : item.moeda === "USD" ? item.valor_mensal * cotacao : item.valor_mensal;
  const doItem = item.origem === "financeiro" ? lancamentos.filter((l) => lancamentoCasa(l, item.busca_financeiro)) : [];
  for (const mes of meses) {
    if (item.origem === "ia" || item.origem === "transcricao") {
      const usd = custoMedidoUsdPorMes[mes] ?? 0;
      out[mes] = { valor: usd * cotacao, origem: "medido" };
      continue;
    }
    if (item.origem === "financeiro") {
      const doMes = doItem.filter((l) => l.mes === mes);
      if (doMes.length) {
        out[mes] = { valor: doMes.reduce((s, l) => s + (Number(l.valor) || 0), 0), origem: "financeiro" };
        continue;
      }
    }
    out[mes] = informado == null ? { valor: null, origem: "sem_valor" } : { valor: informado, origem: "informado" };
  }
  return out;
}
