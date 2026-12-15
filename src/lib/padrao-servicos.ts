// Padrão de serviços da empresa (itens da Liberação de Equipamento + observação) como texto do chamado.

export type PadraoServicoTexto = { name?: string | null; description?: string | null; liberacao_item_id?: string | null };

/** Uma linha: com item, "Item — observação"; texto antigo, só a descrição. */
export function textoDoPadrao(t: PadraoServicoTexto): string {
  const nome = String(t.name ?? "").trim();
  const obs = String(t.description ?? "").trim();
  if (!t.liberacao_item_id) return obs || nome;
  return obs ? `${nome} — ${obs}` : nome;
}

/** Todos os itens da empresa, um por linha (itens primeiro, texto antigo no fim). */
export function textoDosPadroes(lista: PadraoServicoTexto[]): string {
  const itens = lista.filter((t) => t.liberacao_item_id).map((t) => `• ${textoDoPadrao(t)}`);
  const antigos = lista.filter((t) => !t.liberacao_item_id).map(textoDoPadrao).filter(Boolean);
  return [...itens, ...antigos].join("\n");
}
