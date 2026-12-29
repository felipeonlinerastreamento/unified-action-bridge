// Relatórios contam só a Online (pedido do Felipe, 29/12/2026). A empresa vem do número de WhatsApp
// (`channels.empresa`): vazia = Online; preenchida (ex.: "Seu Instalador") = outra empresa, fica fora.
// Registro sem canal (chamado aberto à mão, por e-mail ou por rotina) é da Online e continua contando.

export type CanalEmpresa = { id: string; empresa?: string | null };

/** Ids dos canais que não são da Online. */
export function canaisForaDaOnline(canais: CanalEmpresa[] | null | undefined): string[] {
  return (canais ?? []).filter((c) => {
    const empresa = String(c.empresa ?? "").trim();
    return empresa !== "" && !/^online\b/i.test(empresa);
  }).map((c) => c.id);
}

/** Condição do PostgREST: sem canal ou canal da Online. `null` quando não há canal de outra empresa. */
export function condicaoSoOnline(fora: string[]): string | null {
  return fora.length ? `channel_id.is.null,channel_id.not.in.(${fora.join(",")})` : null;
}

/** Aplica a condição numa consulta que tem a coluna `channel_id` (soma com outros filtros `.or()` por E). */
export function soOnline<Q>(consulta: Q, fora: string[]): Q {
  const condicao = condicaoSoOnline(fora);
  return condicao ? (consulta as any).or(condicao) : consulta;
}

/** Mesma regra para linhas já lidas (tabelas ligadas ao chamado). */
export function ehDaOnline(channelId: string | null | undefined, fora: string[]): boolean {
  return !channelId || !fora.includes(channelId);
}
