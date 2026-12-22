// Regras puras da paginação das tabelas (50/100/todos). Sem React nem navegador para ficar testável.
// A paginação só corta o que aparece na tela: buscas, filtros de coluna, contagens, totais e a
// exportação continuam usando todas as linhas filtradas.

export const TAMANHOS_PAGINA = ["50", "100", "todos"] as const;
export type TamanhoPagina = (typeof TAMANHOS_PAGINA)[number];
export const TAMANHO_PADRAO: TamanhoPagina = "50";

export function tamanhoValido(v: unknown, padrao: TamanhoPagina = TAMANHO_PADRAO): TamanhoPagina {
  return typeof v === "string" && (TAMANHOS_PAGINA as readonly string[]).includes(v) ? (v as TamanhoPagina) : padrao;
}

export type Pagina<T> = {
  /** Linhas da página atual. */
  linhas: T[];
  /** Página atual, começando em 0, já ajustada ao total. */
  pagina: number;
  totalPaginas: number;
  /** Posição (1-based) da primeira e da última linha mostradas; 0 quando não há linhas. */
  inicio: number;
  fim: number;
  total: number;
};

export function paginar<T>(rows: T[], tamanho: TamanhoPagina, pagina: number): Pagina<T> {
  const total = rows.length;
  if (tamanho === "todos") {
    return { linhas: rows, pagina: 0, totalPaginas: 1, inicio: total ? 1 : 0, fim: total, total };
  }
  const por = Number(tamanho);
  const totalPaginas = Math.max(1, Math.ceil(total / por));
  const p = Math.min(Math.max(0, Math.floor(Number.isFinite(pagina) ? pagina : 0)), totalPaginas - 1);
  const linhas = rows.slice(p * por, p * por + por);
  return { linhas, pagina: p, totalPaginas, inicio: total ? p * por + 1 : 0, fim: p * por + linhas.length, total };
}
