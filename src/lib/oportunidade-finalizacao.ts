/**
 * "Lançar CRM" ao finalizar um chat da categoria "Assuntos comerciais": deixa uma oportunidade
 * em aberto no CRM com o atendente como responsável. Regras puras, testadas em
 * oportunidade-finalizacao.test.ts.
 */

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** A categoria (tipo de pendência) é "Assuntos comerciais"? Aceita singular/plural, acento e caixa. */
export function ehAssuntoComercial(categoria: string | null | undefined): boolean {
  return /\bassuntos?\s+comercia(is|l)\b/.test(semAcento(String(categoria ?? "")));
}

/** Título que aparece no Kanban: "Assuntos comerciais — <cliente>". */
export function tituloOportunidade(cliente: string | null | undefined): string {
  const c = String(cliente ?? "").trim();
  return (c ? `Assuntos comerciais — ${c}` : "Assuntos comerciais").slice(0, 140);
}

export function notasOportunidadeFinalizacao(p: { observacao?: string; protocolo?: string | null; atendente?: string | null }): string {
  const linhas = [
    `Lançada na finalização do atendimento${p.protocolo ? ` (protocolo ${p.protocolo})` : ""}${p.atendente ? ` por ${p.atendente}` : ""} — categoria Assuntos comerciais.`,
  ];
  if (p.observacao?.trim()) linhas.push("", p.observacao.trim());
  return linhas.join("\n");
}
