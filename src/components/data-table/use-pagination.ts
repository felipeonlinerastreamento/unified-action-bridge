import { useEffect, useMemo, useState } from "react";
import { paginar, tamanhoValido, TAMANHO_PADRAO, type TamanhoPagina } from "@/lib/table-pagination";

/**
 * Paginação 50/100/todos de uma tabela. Recebe as linhas JÁ filtradas (busca + filtros de coluna)
 * e devolve só as da página atual; contagens, totais e exportação devem continuar usando as linhas
 * filtradas inteiras. Volta para a página 1 quando `resetKeys` mudar (filtros, busca, abas).
 * Com `storageKey`, o tamanho escolhido fica salvo neste navegador.
 */
export function usePagination<T>(rows: T[], opts: { storageKey?: string; padrao?: TamanhoPagina; resetKeys?: unknown[] } = {}) {
  const { storageKey, padrao = TAMANHO_PADRAO, resetKeys = [] } = opts;
  const key = storageKey ? `table-page-size:${storageKey}` : null;
  const [tamanho, setTamanhoState] = useState<TamanhoPagina>(padrao);
  const [pagina, setPagina] = useState(0);

  useEffect(() => {
    if (!key) return;
    try { setTamanhoState(tamanhoValido(window.localStorage.getItem(key), padrao)); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const setTamanho = (t: TamanhoPagina) => {
    setTamanhoState(t);
    setPagina(0);
    if (key) { try { window.localStorage.setItem(key, t); } catch { /* ignore */ } }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setPagina(0); }, resetKeys);

  const atual = useMemo(() => paginar(rows, tamanho, pagina), [rows, tamanho, pagina]);
  return { ...atual, tamanho, setTamanho, setPagina };
}

export type PaginationState<T> = ReturnType<typeof usePagination<T>>;
