// Leitura do Financeiro para as ferramentas de análise (DRE, totais, lançamentos).
// Sempre com o cliente do usuário conectado: a RLS (can_access_finance) continua valendo.
import type { FinCategoria } from "@/lib/finance";
import { fimDoMes, type LancAnalise } from "@/lib/finance-analise";

/** Teto de linhas lidas por consulta (o mesmo da tela do Financeiro). */
export const MAX_LINHAS = 50_000;
const PAGINA = 1000;

export const COLUNAS_LANC =
  "id, tipo, empresa_id, categoria_id, contraparte, documento_contraparte, descricao, valor, data_emissao, vencimento, competencia, data_pagamento, valor_pago, status, origem, revisado, observacao, perda_provavel";

export type LancLido = LancAnalise & { observacao?: string | null };
export type CampoData = "competencia" | "vencimento" | "pagamento" | "caixa";
export type FiltroEmpresa = { id: string } | "sem" | null;

/** Todas as categorias (inclusive inativas, porque lançamentos antigos ainda apontam para elas). */
export async function carregarCategorias(sb: any): Promise<{ categorias: FinCategoria[] } | { error: string }> {
  const { data, error } = await sb.from("fin_categorias").select("id, nome, tipo, grupo_dre, ordem").order("ordem");
  if (error) return { error: error.message };
  return { categorias: (data ?? []) as FinCategoria[] };
}

/** Converte o código da empresa (ou SEM) no filtro; erro com os códigos válidos se não achar. */
export async function resolverEmpresa(
  sb: any,
  codigo: string | null | undefined,
): Promise<{ filtro: FiltroEmpresa; rotulo: string } | { error: string }> {
  const c = String(codigo ?? "").trim().toUpperCase();
  if (!c || c === "TODAS") return { filtro: null, rotulo: "Todas as empresas" };
  if (c === "SEM") return { filtro: "sem", rotulo: "Lançamentos sem empresa" };
  const { data, error } = await sb.from("fin_empresas").select("id, codigo, nome");
  if (error) return { error: error.message };
  const emp = (data ?? []).find((e: any) => String(e.codigo).toUpperCase() === c);
  if (!emp) {
    const codigos = (data ?? []).map((e: any) => e.codigo).join(", ") || "nenhuma";
    return { error: `Empresa "${codigo}" não encontrada. Códigos cadastrados: ${codigos}.` };
  }
  return { filtro: { id: emp.id }, rotulo: `${emp.codigo} - ${emp.nome}` };
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Acha a categoria pelo nome (sem diferenciar maiúsculas/acentos); erro com sugestões. */
export function acharCategoria(categorias: FinCategoria[], nome: string): { categoria: FinCategoria } | { error: string } {
  const alvo = semAcento(nome);
  const exata = categorias.find((c) => semAcento(c.nome) === alvo);
  if (exata) return { categoria: exata };
  const parecidas = categorias.filter((c) => semAcento(c.nome).includes(alvo)).map((c) => c.nome).slice(0, 10);
  return {
    error: parecidas.length
      ? `Categoria "${nome}" não encontrada. Parecidas: ${parecidas.join("; ")}.`
      : `Categoria "${nome}" não encontrada. Veja os nomes em financeiro_categorias.`,
  };
}

/** Intervalo de datas (AAAA-MM-DD) que cobre os meses dados. */
export function intervaloDosMeses(meses: string[]): { de: string; ate: string } {
  return { de: meses[0], ate: fimDoMes(meses[meses.length - 1]) };
}

/**
 * Lê fin_lancamentos em páginas de 1000 com os filtros feitos no banco.
 * campo "caixa" = pagos com data de pagamento (ou vencimento, se não houver) no intervalo.
 */
export async function carregarLancamentos(
  sb: any,
  opts: {
    de: string;
    ate: string;
    campo: CampoData;
    tipo?: "pagar" | "receber" | null;
    empresa?: FiltroEmpresa;
    categoriaId?: string | null;
  },
): Promise<{ lancamentos: LancLido[]; truncado: boolean } | { error: string }> {
  const todos: LancLido[] = [];
  for (let de = 0; de < MAX_LINHAS; de += PAGINA) {
    let q = sb.from("fin_lancamentos").select(COLUNAS_LANC);
    if (opts.campo === "caixa") {
      q = q
        .eq("status", "pago")
        .or(
          `and(data_pagamento.gte.${opts.de},data_pagamento.lte.${opts.ate}),and(data_pagamento.is.null,vencimento.gte.${opts.de},vencimento.lte.${opts.ate})`,
        );
    } else {
      const col = opts.campo === "pagamento" ? "data_pagamento" : opts.campo;
      q = q.gte(col, opts.de).lte(col, opts.ate);
    }
    if (opts.tipo) q = q.eq("tipo", opts.tipo);
    if (opts.empresa === "sem") q = q.is("empresa_id", null);
    else if (opts.empresa) q = q.eq("empresa_id", opts.empresa.id);
    if (opts.categoriaId) q = q.eq("categoria_id", opts.categoriaId);
    const { data, error } = await q.order("id").range(de, de + PAGINA - 1);
    if (error) return { error: error.message };
    todos.push(...((data ?? []) as LancLido[]));
    if (!data || data.length < PAGINA) return { lancamentos: todos, truncado: false };
  }
  return { lancamentos: todos, truncado: true };
}
