// Leitura analítica do Financeiro para o conector do Claude (DRE por período/empresa,
// lançamentos filtrados, totais por categoria e qualidade dos dados). Regras puras,
// sem acesso a banco: testadas em finance-analise.test.ts.

import {
  calcularDreMensal,
  hojeSP,
  mesDreDe,
  round2,
  statusVisivel,
  type FinCategoria,
  type FinLancamento,
  type FinStatusVisivel,
  type RegimeDre,
} from "./finance";

export type LancAnalise = FinLancamento & {
  empresa_id?: string | null;
  origem?: string | null;
  revisado?: boolean | null;
  perda_provavel?: boolean | null;
  data_emissao?: string | null;
  documento_contraparte?: string | null;
};

/** Máximo de meses por consulta de DRE/totais (evita respostas enormes). */
export const MAX_MESES = 36;

/** "AAAA-MM" ou "AAAA-MM-DD" -> "AAAA-MM-01"; null se inválido. */
export function normalizarMes(s: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12) return null;
  return `${m[1]}-${m[2]}-01`;
}

function somarMeses(mes: string, n: number): string {
  const [y, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/** Último dia (AAAA-MM-DD) do mês de "AAAA-MM-01". */
export function fimDoMes(mes: string): string {
  const prox = somarMeses(mes, 1);
  const d = new Date(`${prox}T00:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

/**
 * Meses do período (inclusive). Sem "de"/"ate": os 12 meses até o mês de hoje.
 * Erro se o período for invertido ou passar de MAX_MESES.
 */
export function mesesDoPeriodo(
  de?: string | null,
  ate?: string | null,
  hoje: string = hojeSP(),
): { meses: string[] } | { erro: string } {
  const fim = ate ? normalizarMes(ate) : normalizarMes(hoje);
  if (!fim) return { erro: "Data final inválida (use AAAA-MM)." };
  const ini = de ? normalizarMes(de) : somarMeses(fim, -11);
  if (!ini) return { erro: "Data inicial inválida (use AAAA-MM)." };
  if (ini > fim) return { erro: "O início do período é depois do fim." };
  const meses: string[] = [];
  for (let m = ini; m <= fim; m = somarMeses(m, 1)) {
    meses.push(m);
    if (meses.length > MAX_MESES) return { erro: `Período maior que ${MAX_MESES} meses; divida a consulta.` };
  }
  return { meses };
}

const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Categorias que movimentam dinheiro mas não são resultado da operação
 * (empréstimos, aportes, aplicações, transferências entre empresas, retirada de sócios...).
 * Ficam fora do resultado operacional e aparecem à parte, para a análise de rentabilidade.
 */
const NAO_OPERACIONAL: RegExp[] = [
  /aporte/,
  /emprestimo/,
  /aplicac(ao|oes)/,
  /resgate/,
  /rentabilidade aplicac/,
  /transferencias? entre/,
  /retirada de socios/,
  /^retirada$/,
  /capital de giro/,
  /consorcio/,
  /titulo de capitalizacao/,
  /ajuste de caixa/,
];

export function ehNaoOperacional(nomeCategoria: string | null | undefined): boolean {
  const n = sem(String(nomeCategoria ?? ""));
  return !!n && NAO_OPERACIONAL.some((re) => re.test(n));
}

function tipoDe(l: LancAnalise, cat?: FinCategoria): "receita" | "despesa" {
  return cat?.tipo ?? (l.tipo === "receber" ? "receita" : "despesa");
}

function valorNoRegime(l: LancAnalise, regime: RegimeDre): number {
  return Number((regime === "caixa" ? l.valor_pago ?? l.valor : l.valor) || 0);
}

/** Margem em % (resultado / receita), 1 casa; null sem receita. */
export function margemPct(resultado: number, receita: number): number | null {
  if (!receita) return null;
  return Math.round((resultado / receita) * 1000) / 10;
}

export type QualidadeDados = {
  lancamentos_no_periodo: number;
  por_tipo: { receber: number; pagar: number };
  por_origem: Record<string, number>;
  sem_categoria: { qtd: number; valor: number };
  sem_empresa: number;
  nao_revisados: number;
  meses_sem_receita: string[];
  meses_sem_despesa: string[];
  avisos: string[];
};

/**
 * O quanto dá para confiar na análise: volume, lacunas por mês, falta de categoria
 * e concentração das despesas num grupo genérico do DRE.
 */
export function qualidadeDosDados(
  lancamentos: LancAnalise[],
  categorias: FinCategoria[],
  meses: string[],
  regime: RegimeDre,
): QualidadeDados {
  const catById = new Map(categorias.map((c) => [c.id, c]));
  const noPeriodo = new Set(meses);
  const porOrigem: Record<string, number> = {};
  const receitaMes = new Map<string, number>();
  const despesaMes = new Map<string, number>();
  let receber = 0, pagar = 0, semCatQtd = 0, semCatValor = 0, semEmpresa = 0, naoRevisados = 0;
  let despesaTotal = 0, despesaOutras = 0, valorTotal = 0;
  for (const l of lancamentos) {
    const m = mesDreDe(l, regime);
    if (!m || !noPeriodo.has(m)) continue;
    const cat = l.categoria_id ? catById.get(l.categoria_id) : undefined;
    const v = valorNoRegime(l, regime);
    valorTotal += v;
    if (l.tipo === "receber") receber++; else pagar++;
    const origem = l.origem || "desconhecida";
    porOrigem[origem] = (porOrigem[origem] ?? 0) + 1;
    if (!cat) { semCatQtd++; semCatValor += v; }
    if (!l.empresa_id) semEmpresa++;
    if (l.revisado === false) naoRevisados++;
    const tipo = tipoDe(l, cat);
    if (tipo === "receita") receitaMes.set(m, (receitaMes.get(m) ?? 0) + v);
    else {
      despesaMes.set(m, (despesaMes.get(m) ?? 0) + v);
      if (!ehNaoOperacional(cat?.nome)) {
        despesaTotal += v;
        if (!cat || /^outras despesas$/i.test(cat.grupo_dre)) despesaOutras += v;
      }
    }
  }
  const total = receber + pagar;
  const mesesSemReceita = meses.filter((m) => !(receitaMes.get(m) ?? 0));
  const mesesSemDespesa = meses.filter((m) => !(despesaMes.get(m) ?? 0));
  const avisos: string[] = [];
  if (total === 0) avisos.push("Nenhum lançamento no período: não dá para analisar.");
  else if (total < 30) avisos.push(`Só ${total} lançamentos no período: pouco dado, a análise fica limitada.`);
  if (total > 0 && mesesSemReceita.length) avisos.push(`${mesesSemReceita.length} de ${meses.length} meses sem nenhuma receita lançada.`);
  if (total > 0 && mesesSemDespesa.length) avisos.push(`${mesesSemDespesa.length} de ${meses.length} meses sem nenhuma despesa lançada.`);
  if (valorTotal > 0 && semCatValor / valorTotal > 0.1) avisos.push(`${Math.round((semCatValor / valorTotal) * 100)}% do valor do período está sem categoria.`);
  if (despesaTotal > 0 && despesaOutras / despesaTotal > 0.5) {
    avisos.push(`${Math.round((despesaOutras / despesaTotal) * 100)}% das despesas operacionais estão no grupo genérico "Outras despesas"; use os totais por categoria para ver o custo de verdade.`);
  }
  if (total > 0 && naoRevisados / total > 0.2) avisos.push(`${naoRevisados} lançamentos ainda não revisados.`);
  return {
    lancamentos_no_periodo: total,
    por_tipo: { receber, pagar },
    por_origem: porOrigem,
    sem_categoria: { qtd: semCatQtd, valor: round2(semCatValor) },
    sem_empresa: semEmpresa,
    nao_revisados: naoRevisados,
    meses_sem_receita: mesesSemReceita,
    meses_sem_despesa: mesesSemDespesa,
    avisos,
  };
}

/**
 * DRE do período separando o resultado operacional dos movimentos não operacionais
 * (empréstimos, aportes, aplicações, transferências, retirada de sócios).
 */
export function dreAnalitico(lancamentos: LancAnalise[], categorias: FinCategoria[], meses: string[], regime: RegimeDre) {
  const catById = new Map(categorias.map((c) => [c.id, c]));
  const operacionais: LancAnalise[] = [];
  const naoOperacionais: LancAnalise[] = [];
  for (const l of lancamentos) {
    const cat = l.categoria_id ? catById.get(l.categoria_id) : undefined;
    (ehNaoOperacional(cat?.nome) ? naoOperacionais : operacionais).push(l);
  }
  const op = calcularDreMensal(operacionais, categorias, meses, regime);
  const totalOp = (arr: number[]) => round2(arr.reduce((s, x) => s + x, 0));
  const receita = totalOp(op.receitas);
  const despesa = totalOp(op.despesas);
  const resultado = round2(receita - despesa);

  // Não operacionais por categoria (entradas e saídas no período).
  const pos = new Set(meses);
  const naoOp = new Map<string, { categoria: string; tipo: "receita" | "despesa"; total: number; qtd: number }>();
  for (const l of naoOperacionais) {
    const m = mesDreDe(l, regime);
    if (!m || !pos.has(m)) continue;
    const cat = catById.get(l.categoria_id as string)!;
    const tipo = tipoDe(l, cat);
    const k = `${tipo}|${cat.nome}`;
    const cur = naoOp.get(k) ?? { categoria: cat.nome, tipo, total: 0, qtd: 0 };
    cur.total += valorNoRegime(l, regime);
    cur.qtd++;
    naoOp.set(k, cur);
  }
  const naoOpLista = [...naoOp.values()].map((x) => ({ ...x, total: round2(x.total) })).sort((a, b) => b.total - a.total);
  const entradasNaoOp = round2(naoOpLista.filter((x) => x.tipo === "receita").reduce((s, x) => s + x.total, 0));
  const saidasNaoOp = round2(naoOpLista.filter((x) => x.tipo === "despesa").reduce((s, x) => s + x.total, 0));

  const mesesComDados = meses.filter((_, i) => op.receitas[i] || op.despesas[i]).length;
  return {
    regime,
    meses: meses.map((m) => m.slice(0, 7)),
    operacional: {
      linhas: op.linhas,
      receitas_por_mes: op.receitas,
      despesas_por_mes: op.despesas,
      resultado_por_mes: op.resultado,
      margem_por_mes: meses.map((_, i) => margemPct(op.resultado[i], op.receitas[i])),
    },
    totais: {
      receita_operacional: receita,
      despesa_operacional: despesa,
      resultado_operacional: resultado,
      margem_operacional_pct: margemPct(resultado, receita),
      meses_com_dados: mesesComDados,
      resultado_medio_mensal: mesesComDados ? round2(resultado / mesesComDados) : null,
      meses_com_prejuizo: op.resultado.filter((r, i) => r < 0 && (op.receitas[i] || op.despesas[i])).length,
    },
    nao_operacional: {
      itens: naoOpLista,
      entradas: entradasNaoOp,
      saidas: saidasNaoOp,
      resultado_apos_nao_operacional: round2(resultado + entradasNaoOp - saidasNaoOp),
    },
  };
}

export type TotalCategoria = {
  categoria: string;
  tipo: "receita" | "despesa";
  grupo_dre: string;
  nao_operacional: boolean;
  total: number;
  qtd: number;
  pct_do_tipo: number;
};

/** Totais por categoria no período (receitas e despesas), com a fatia de cada uma no seu tipo. */
export function totaisPorCategoria(lancamentos: LancAnalise[], categorias: FinCategoria[], meses: string[], regime: RegimeDre): TotalCategoria[] {
  const catById = new Map(categorias.map((c) => [c.id, c]));
  const pos = new Set(meses);
  const map = new Map<string, Omit<TotalCategoria, "pct_do_tipo">>();
  for (const l of lancamentos) {
    const m = mesDreDe(l, regime);
    if (!m || !pos.has(m)) continue;
    const cat = l.categoria_id ? catById.get(l.categoria_id) : undefined;
    const tipo = tipoDe(l, cat);
    const nome = cat?.nome ?? "(sem categoria)";
    const k = `${tipo}|${nome}`;
    const cur = map.get(k) ?? {
      categoria: nome,
      tipo,
      grupo_dre: cat?.grupo_dre ?? (tipo === "receita" ? "Receitas sem categoria" : "Despesas sem categoria"),
      nao_operacional: ehNaoOperacional(cat?.nome),
      total: 0,
      qtd: 0,
    };
    cur.total += valorNoRegime(l, regime);
    cur.qtd++;
    map.set(k, cur);
  }
  const arr = [...map.values()].map((x) => ({ ...x, total: round2(x.total) }));
  const somaTipo = (t: "receita" | "despesa") => arr.filter((x) => x.tipo === t && !x.nao_operacional).reduce((s, x) => s + x.total, 0);
  const soma = { receita: somaTipo("receita"), despesa: somaTipo("despesa") };
  return arr
    .map((x) => ({ ...x, pct_do_tipo: !x.nao_operacional && soma[x.tipo] ? Math.round((x.total / soma[x.tipo]) * 1000) / 10 : 0 }))
    .sort((a, b) => (a.tipo === b.tipo ? b.total - a.total : a.tipo === "receita" ? -1 : 1));
}

export type Agrupamento = "categoria" | "fornecedor" | "centro_de_custo";

/** Centro de custo gravado na observação pelo import do Bom Controle ("Centro de custo: X"). */
export function centroDeCusto(observacao: string | null | undefined): string | null {
  const m = /Centro de custo:\s*([^·]+)/i.exec(String(observacao ?? ""));
  return m ? m[1].trim() || null : null;
}

export type TotalAgrupado = {
  chave: string;
  tipo: "receita" | "despesa";
  total: number;
  qtd: number;
  pct_do_tipo: number;
  /** Categorias que compõem a linha (só quando o agrupamento não é por categoria), maiores primeiro. */
  categorias: string[];
};

/**
 * Totais do período por fornecedor/cliente (contraparte) ou por centro de custo, só com lançamentos
 * operacionais (empréstimos, aportes, retiradas etc. ficam fora). Opcionalmente só algumas categorias.
 */
export function totaisAgrupados(
  lancamentos: (LancAnalise & { observacao?: string | null })[],
  categorias: FinCategoria[],
  meses: string[],
  regime: RegimeDre,
  por: Exclude<Agrupamento, "categoria">,
): TotalAgrupado[] {
  const catById = new Map(categorias.map((c) => [c.id, c]));
  const pos = new Set(meses);
  const map = new Map<string, { chave: string; tipo: "receita" | "despesa"; total: number; qtd: number; cats: Map<string, number> }>();
  for (const l of lancamentos) {
    const m = mesDreDe(l, regime);
    if (!m || !pos.has(m)) continue;
    const cat = l.categoria_id ? catById.get(l.categoria_id) : undefined;
    if (ehNaoOperacional(cat?.nome)) continue;
    const tipo = tipoDe(l, cat);
    const chave = por === "fornecedor"
      ? (l.contraparte?.trim() || "(sem contraparte)")
      : (centroDeCusto(l.observacao) ?? "(sem centro de custo)");
    const k = `${tipo}|${sem(chave)}`;
    const cur = map.get(k) ?? { chave, tipo, total: 0, qtd: 0, cats: new Map<string, number>() };
    const v = valorNoRegime(l, regime);
    cur.total += v;
    cur.qtd++;
    const nomeCat = cat?.nome ?? "(sem categoria)";
    cur.cats.set(nomeCat, (cur.cats.get(nomeCat) ?? 0) + v);
    map.set(k, cur);
  }
  const arr = [...map.values()];
  const soma = { receita: 0, despesa: 0 };
  for (const x of arr) soma[x.tipo] += x.total;
  return arr
    .map((x) => ({
      chave: x.chave,
      tipo: x.tipo,
      total: round2(x.total),
      qtd: x.qtd,
      pct_do_tipo: soma[x.tipo] ? Math.round((x.total / soma[x.tipo]) * 1000) / 10 : 0,
      categorias: [...x.cats.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n),
    }))
    .sort((a, b) => (a.tipo === b.tipo ? b.total - a.total : a.tipo === "receita" ? -1 : 1));
}

export type FiltroLista = {
  status?: FinStatusVisivel | null;
  texto?: string | null;
};

/** Filtros feitos em memória (status com "vencido" calculado e busca em contraparte/descrição/observação). */
export function filtrarLancamentos<T extends LancAnalise & { observacao?: string | null }>(lancamentos: T[], f: FiltroLista, hoje: string = hojeSP()): T[] {
  const t = f.texto ? sem(f.texto) : "";
  return lancamentos.filter((l) => {
    if (f.status && statusVisivel(l, hoje) !== f.status) return false;
    if (t) {
      const alvo = sem([l.contraparte, l.descricao, l.observacao, l.documento_contraparte].filter(Boolean).join(" "));
      if (!alvo.includes(t)) return false;
    }
    return true;
  });
}
