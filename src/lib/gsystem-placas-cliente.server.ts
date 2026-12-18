// Lê no GSystem (só GET /veiculos) os veículos de um cliente: percorre a lista paginada e filtra pelo cliente,
// com limite de tempo. Usado pela ferramenta MCP financeiro_mensalidades_placas e pela ficha do cliente no Pós-venda.
import { linhaMensalidade, resumoMensalidades, veiculoDoCliente } from "@/lib/gsystem-mensalidades";

export async function veiculosDoClienteGsystem(alvo: { key?: string | null; nome?: string | null }, tempoMaxMs = 25_000) {
  const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
  const { listFrom } = await import("@/lib/estoque-vinculos.server");
  const veiculos: any[] = [];
  const inicio = Date.now();
  let cursor: string | undefined;
  for (let pagina = 0; pagina < 300; pagina++) {
    if (Date.now() - inicio > tempoMaxMs) return { veiculos, completo: false };
    const qs = new URLSearchParams({ Limit: "100" });
    if (cursor) qs.set("Cursor", cursor);
    const res: any = await gsystemApiFetch(`/veiculos?${qs.toString()}`);
    const lista = listFrom(res);
    veiculos.push(...lista.filter((v) => veiculoDoCliente(v, alvo)));
    cursor = Array.isArray(res) ? undefined : (res?.Pagination?.NextCursor ?? res?.pagination?.nextCursor ?? undefined);
    if (!cursor || !lista.length) return { veiculos, completo: true };
  }
  return { veiculos, completo: false };
}

export async function placasDoClienteGsystem(alvo: { key?: string | null; nome?: string | null }, tempoMaxMs = 25_000) {
  const { veiculos, completo } = await veiculosDoClienteGsystem(alvo, tempoMaxMs);
  return { ...resumoMensalidades(veiculos.map(linhaMensalidade)), completo };
}
