// Oportunidade × Pós-venda: regras puras usadas pela ficha do cliente da carteira e pelo funil.
// A oportunidade fica ligada ao cliente da carteira por `crm_opportunities.carteira_id`
// (preenchido pelo gatilho da migração 0145 pelo CNPJ/CPF ou pela empresa vinculada).

/** Só os dígitos de um CNPJ/CPF. */
export function soDigitos(doc: string | null | undefined): string {
  return (doc ?? "").replace(/\D/g, "");
}

/** CNPJ (14 dígitos) ou CPF (11) com pontuação; outro tamanho volta só com os dígitos. */
export function mascaraDocumento(doc: string | null | undefined): string {
  const d = soDigitos(doc);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return d;
}

/** Valor digitado em reais ("1.234,56", "150", "150,5") → número, ou null quando vazio ou inválido. */
export function lerValorReais(txt: string | null | undefined): number | null {
  const t = (txt ?? "").trim().replace(/^R\$\s*/i, "");
  if (!t) return null;
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Nome de arquivo seguro para o storage (sem acento, espaço ou símbolo). */
export function nomeArquivoSeguro(nome: string): string {
  const limpo = nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return limpo || "arquivo";
}

/** Caminho do anexo da oportunidade no bucket privado crm-projetos (as regras de acesso leem a pasta). */
export function caminhoAnexoOportunidade(opportunityId: string, nome: string, agora = Date.now()): string {
  return `oportunidades/${opportunityId}/${agora}_${nomeArquivoSeguro(nome)}`;
}

export const LIMITE_ANEXO_BYTES = 25 * 1024 * 1024;

export type SituacaoOportunidade = "aberta" | "ganha" | "perdida";

/** Situação da oportunidade para mostrar na ficha do cliente. */
export function situacaoOportunidade(status: string | null | undefined): SituacaoOportunidade {
  if (status === "won") return "ganha";
  if (status === "lost") return "perdida";
  return "aberta";
}

/** Abertas primeiro (mais recentes antes), depois as fechadas. */
export function ordenarOportunidadesDoCliente<T extends { status: string | null; created_at: string }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    const fa = situacaoOportunidade(a.status) === "aberta" ? 0 : 1;
    const fb = situacaoOportunidade(b.status) === "aberta" ? 0 : 1;
    if (fa !== fb) return fa - fb;
    return b.created_at.localeCompare(a.created_at);
  });
}

/** Título da oportunidade criada a partir do pós-venda: o que foi oferecido; sem texto, um título padrão. */
export function tituloOportunidadePosVenda(oferecido: string, nomeCliente: string): string {
  const t = oferecido.trim().replace(/\s+/g, " ");
  const base = t || `Nova oferta · ${nomeCliente.trim()}`;
  return base.slice(0, 200);
}
