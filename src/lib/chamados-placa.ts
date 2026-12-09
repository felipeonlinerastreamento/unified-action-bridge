// Aviso ao abrir chamado para uma placa que já tem chamado aberto ou chamado recente (pedido do Felipe, 09/12).
// Regras puras testadas em chamados-placa.test.ts.

import { normalizarPlaca } from "./placas-chamado";

export const DIAS_CHAMADO_RECENTE = 30;

/** A placa como pode estar gravada no chamado: sem/ com hífen e nos padrões antigo e Mercosul. */
export function variantesBuscaPlaca(placa: string): string[] {
  const n = normalizarPlaca(placa);
  if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(n)) return n ? [n] : [];
  const c = n[4];
  const outro = /[0-9]/.test(c) ? String.fromCharCode(65 + Number(c)) : c <= "J" ? String(c.charCodeAt(0) - 65) : null;
  const base = outro ? [n, n.slice(0, 4) + outro + n.slice(5)] : [n];
  return base.flatMap((p) => [p, `${p.slice(0, 3)}-${p.slice(3)}`]);
}

export type ChamadoPlaca = {
  id: string;
  protocol_number: number | string | null;
  plate: string | null;
  category: string | null;
  sector: string | null;
  status: string;
  created_at: string;
  closed_at: string | null;
};

/** Separa os chamados da placa em abertos e recentes (finalizados nos últimos N dias), sem o chamado atual. */
export function classificarChamadosPlaca(
  rows: ChamadoPlaca[],
  opts: { agora?: Date; dias?: number; excluirIds?: (string | null | undefined)[] } = {},
): { abertos: ChamadoPlaca[]; recentes: ChamadoPlaca[] } {
  const agora = (opts.agora ?? new Date()).getTime();
  const limite = agora - (opts.dias ?? DIAS_CHAMADO_RECENTE) * 86_400_000;
  const fora = new Set((opts.excluirIds ?? []).filter(Boolean));
  const vistos = new Set<string>();
  const abertos: ChamadoPlaca[] = [];
  const recentes: ChamadoPlaca[] = [];
  for (const r of rows) {
    if (fora.has(r.id) || vistos.has(r.id)) continue;
    vistos.add(r.id);
    if (r.status !== "finalizado") abertos.push(r);
    else if (new Date(r.closed_at || r.created_at).getTime() >= limite) recentes.push(r);
  }
  const porData = (a: ChamadoPlaca, b: ChamadoPlaca) => (b.closed_at || b.created_at).localeCompare(a.closed_at || a.created_at);
  return { abertos: abertos.sort(porData), recentes: recentes.sort(porData) };
}
