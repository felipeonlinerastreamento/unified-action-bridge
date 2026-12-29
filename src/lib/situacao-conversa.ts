// Cliente × Interno × Fornecedor na conversa (colunas interno/interno_motivo/interno_manual, migração 0202).
// Fornecedor é uma conversa fora dos números do atendimento, como a interna: por isso grava interno = true, e
// todo relatório que já tira as internas tira o fornecedor junto. O que separa os dois é o motivo "fornecedor",
// o mesmo que a rotina de 15 minutos usa para o telefone cadastrado em Fornecedores.

export type SituacaoConversa = "cliente" | "interno" | "fornecedor";
export type ModoMarcacao = SituacaoConversa | "auto";

export const NOME_SITUACAO: Record<SituacaoConversa, string> = {
  cliente: "Cliente", interno: "Interno", fornecedor: "Fornecedor",
};

export function situacaoDaConversa(interno: boolean | null | undefined, motivo: string | null | undefined): SituacaoConversa {
  if (interno !== true) return "cliente";
  return /^\s*fornecedor/i.test(motivo ?? "") ? "fornecedor" : "interno";
}

/** Colunas gravadas ao marcar à mão. "auto" devolve a decisão à rotina de 15 minutos. */
export function camposDaMarcacao(modo: ModoMarcacao) {
  switch (modo) {
    case "interno": return { interno: true, interno_manual: true, interno_motivo: "marcado pela equipe" };
    case "fornecedor": return { interno: true, interno_manual: true, interno_motivo: "fornecedor" };
    case "cliente": return { interno: false, interno_manual: false, interno_motivo: null };
    case "auto": return { interno_manual: null };
  }
}

/** Filtro de contatos da lista da Central. */
export function passaFiltroContato(filtro: string, situacao: SituacaoConversa): boolean {
  if (filtro === "clientes") return situacao === "cliente";
  if (filtro === "internos") return situacao === "interno";
  if (filtro === "fornecedores") return situacao === "fornecedor";
  return true;
}
