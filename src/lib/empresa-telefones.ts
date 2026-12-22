/**
 * Telefones de uma empresa ao salvar o cadastro (22/12): só sai do cadastro o número que a pessoa tirou
 * da tela. Antes, salvar a empresa apagava todos os telefones e regravava só os que a tela mostrava; como
 * a tela lia no máximo 1.000 telefones do sistema, números ligados pela Central sumiam (ex.: Fóssil Limpeza).
 */

const digitos = (t: string | null | undefined) => String(t ?? "").replace(/\D/g, "");

/** Números que estavam na tela ao abrir a empresa e não estão mais ao salvar (comparando só os dígitos). */
export function telefonesRemovidos(originais: string[], atuais: string[]): string[] {
  const ficam = new Set(atuais.map(digitos).filter(Boolean));
  return [...new Set(originais.filter((t) => digitos(t) && !ficam.has(digitos(t))))];
}

/** Junta páginas de até `tamanho` linhas (o banco devolve no máximo 1.000 por consulta). */
export async function lerTodasAsPaginas<T>(
  pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  tamanho = 1000,
  limite = 50,
): Promise<T[]> {
  const todas: T[] = [];
  for (let i = 0; i < limite; i++) {
    const { data, error } = await pagina(i * tamanho, i * tamanho + tamanho - 1);
    if (error) throw new Error(error.message);
    const linhas = data ?? [];
    todas.push(...linhas);
    if (linhas.length < tamanho) break;
  }
  return todas;
}
