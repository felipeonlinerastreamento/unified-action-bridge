// Tipo da oportunidade do CRM.
// A tela lista os tipos cadastrados em "Gerenciar" (tabela crm_opportunity_types),
// pelo nome. Os quatro tipos padrão são gravados com o código interno
// (new/upsell/renewal/recovery), que rotinas como a de renovação usam.
// Tipos criados pelo usuário são gravados pelo próprio nome.

const PADRAO: { codigo: string; rotulo: string }[] = [
  { codigo: "new", rotulo: "Nova venda" },
  { codigo: "upsell", rotulo: "Upsell" },
  { codigo: "renewal", rotulo: "Renovação" },
  { codigo: "recovery", rotulo: "Recuperação" },
];

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Converte o que a tela enviou (nome ou código) no valor gravado no banco. */
export function codigoTipoOportunidade(valor: string | null | undefined): string {
  const v = (valor ?? "").trim();
  if (!v) return "new";
  const n = normalizar(v);
  const achado = PADRAO.find((t) => t.codigo === n || normalizar(t.rotulo) === n);
  return achado ? achado.codigo : v;
}

/** Nome mostrado na tela para o valor gravado no banco. */
export function rotuloTipoOportunidade(valor: string | null | undefined): string {
  const v = (valor ?? "").trim();
  if (!v) return "Nova venda";
  const achado = PADRAO.find((t) => t.codigo === v);
  return achado ? achado.rotulo : v;
}
