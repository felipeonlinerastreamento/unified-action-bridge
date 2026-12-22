// Chip de uma placa (1NCE e Kore usam a mesma busca). Só servidor.
/** Acha o ICCID do chip pela placa: espelho de equipamentos do Estoque, depois o veículo no GSystem. */
export async function iccidDaPlaca(supabase: any, placa: string): Promise<{ iccid: string; equipamento: string | null } | null> {
  const { variantesBuscaPlaca } = await import("@/lib/chamados-placa");
  const { iccidDe } = await import("@/lib/chip-fornecedor");
  const alvos = variantesBuscaPlaca(placa);
  if (!alvos.length) return null;
  const doEspelho = async (filtro: (q: any) => any) => {
    const { data } = await filtro(supabase.from("gsystem_equipamentos").select("equipamento, serie, raw")).limit(5);
    const comChip = (data || []).find((r: any) => iccidDe(r.raw?.Chip));
    return comChip ? { iccid: iccidDe(comChip.raw.Chip), equipamento: String(comChip.equipamento ?? comChip.serie ?? "") || null } : null;
  };
  const achado = await doEspelho((q) => q.in("raw->>Placa", alvos));
  if (achado) return achado;
  try {
    const { findVeiculoByPlaca, equipId } = await import("@/lib/estoque-vinculos.server");
    const v = await findVeiculoByPlaca(placa, { completarPelaLista: true });
    const id = v?.Equipamento ? equipId(v.Equipamento) : "";
    if (!id) return null;
    const limpo = id.replace(/[^0-9A-Za-z-]/g, "");
    return await doEspelho((q) => q.or([`equipamento.eq.${limpo}`, `serie.eq.${limpo}`].join(",")));
  } catch { return null; }
}
