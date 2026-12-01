/**
 * Regras puras da cópia temporária dos arquivos do Storage (Lovable → Supabase próprio),
 * usada só na migração. O cursor guarda onde a cópia parou, para cada chamada continuar
 * de onde a anterior terminou. Testado em copia-storage.test.ts.
 */

export type CursorCopia = {
  /** Buckets que ainda faltam, na ordem; o primeiro é o atual. */
  buckets: string[];
  /** Pastas (prefixos) que faltam percorrer no bucket atual; a primeira é a atual. */
  pastas: string[];
  /** Quantos itens da pasta atual já foram tratados. */
  offset: number;
};

export type ItemListado = { name: string; id: string | null };

export function cursorInicial(buckets: string[]): CursorCopia | null {
  const b = buckets.filter((x) => x && !bucketIgnorado(x));
  return b.length ? { buckets: b, pastas: [""], offset: 0 } : null;
}

export function juntarCaminho(pasta: string, nome: string): string {
  return pasta ? `${pasta.replace(/\/+$/, "")}/${nome}` : nome;
}

/** Item sem id na listagem do Storage é uma pasta. */
export function ehPasta(item: ItemListado): boolean {
  return item.id === null || item.id === undefined;
}

/**
 * Avança o cursor depois de tratar `tratados` itens da página atual.
 * `paginaCheia` indica que a listagem veio no limite (pode haver mais itens na mesma pasta).
 * Pastas encontradas entram no fim da fila do bucket atual.
 */
export function avancar(
  c: CursorCopia,
  tratados: number,
  paginaCompleta: boolean,
  paginaCheia: boolean,
  novasPastas: string[],
): CursorCopia | null {
  const pastas = [...c.pastas, ...novasPastas];
  if (!paginaCompleta || paginaCheia) {
    return { buckets: c.buckets, pastas, offset: c.offset + tratados };
  }
  const restantes = pastas.slice(1);
  if (restantes.length) return { buckets: c.buckets, pastas: restantes, offset: 0 };
  const buckets = c.buckets.slice(1);
  return buckets.length ? { buckets, pastas: [""], offset: 0 } : null;
}

/** Codifica o caminho para a URL da API de Storage, mantendo as barras. */
export function caminhoNaUrl(caminho: string): string {
  return caminho.split("/").map(encodeURIComponent).join("/");
}

/** Buckets que não devem ser copiados: os exports de banco que o Lovable gera (contêm o banco inteiro). */
export function bucketIgnorado(bucket: string): boolean {
  return /^database_export/i.test(bucket);
}
