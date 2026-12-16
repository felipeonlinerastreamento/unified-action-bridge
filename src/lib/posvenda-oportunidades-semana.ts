// CRM › Pós-venda › Histórico: valores das oportunidades geradas para os clientes da carteira, por semana.
// Conta as oportunidades do funil ligadas à carteira (`crm_opportunities.carteira_id`, migração 0145),
// pela data em que foram criadas, qualquer que seja a situação depois (aberta, ganha ou perdida).
// Mensal e ativação ficam separados, porque somar R$/mês com R$ de uma vez não diz nada.
import { computeTotals } from "./crm-proposal";
import { chavePeriodo, diaSP, periodosEntre } from "./segmento-cnae";

export type OportunidadeSemana = {
  created_at: string;
  expected_value: number | string | null;
  contract_items: unknown;
  status?: string | null;
  is_teste?: boolean | null;
};

export type ValoresOportunidade = { mensal: number; ativacao: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Mensal e ativação de uma oportunidade pelos itens do contrato (quantidade × valor por item, como o funil).
 * Sem itens (oportunidades antigas, que só pediam o valor/mês), o valor esperado conta como mensal.
 */
export function valoresDaOportunidade(o: Pick<OportunidadeSemana, "expected_value" | "contract_items">): ValoresOportunidade {
  const itens = Array.isArray(o.contract_items) ? (o.contract_items as any[]) : [];
  if (itens.length) {
    const t = computeTotals(itens.map((it) => ({
      quantity: Number(it?.quantity) || 0,
      activationValue: Number(it?.activationValue) || 0,
      monthlyValue: Number(it?.monthlyValue) || 0,
    })));
    return { mensal: t.monthly, ativacao: t.activation };
  }
  return { mensal: r2(Number(o.expected_value) || 0), ativacao: 0 };
}

export type LinhaSemana = {
  /** Segunda-feira da semana (aaaa-mm-dd). */
  semana: string;
  quantidade: number;
  mensal: number;
  ativacao: number;
  ganhas: number;
};

/** Segunda-feira da semana de hoje e a de N semanas atrás (inclusive), no horário de São Paulo. */
export function intervaloSemanas(semanas: number, agora = new Date()): { de: string; ate: string } {
  const ate = diaSP(agora.toISOString());
  const segunda = chavePeriodo(ate, "semana");
  const de = new Date(Date.parse(`${segunda}T12:00:00Z`) - (Math.max(1, semanas) - 1) * 7 * 86_400_000).toISOString().slice(0, 10);
  return { de, ate };
}

/**
 * Uma linha por semana (segunda a domingo, horário de São Paulo) entre `de` e `ate`, sem pular semanas vazias.
 * Oportunidades do modo teste ficam de fora.
 */
export function seriePorSemana(opps: OportunidadeSemana[], de: string, ate: string): LinhaSemana[] {
  const linhas = new Map<string, LinhaSemana>(
    periodosEntre(de, ate, "semana").map((s) => [s, { semana: s, quantidade: 0, mensal: 0, ativacao: 0, ganhas: 0 }]),
  );
  for (const o of opps) {
    if (o.is_teste) continue;
    const dia = diaSP(o.created_at);
    if (dia < de || dia > ate) continue;
    const l = linhas.get(chavePeriodo(dia, "semana"));
    if (!l) continue;
    const v = valoresDaOportunidade(o);
    l.quantidade += 1;
    l.mensal = r2(l.mensal + v.mensal);
    l.ativacao = r2(l.ativacao + v.ativacao);
    if (o.status === "won") l.ganhas += 1;
  }
  return [...linhas.values()].sort((a, b) => a.semana.localeCompare(b.semana));
}

/** Rótulo curto da semana para o eixo: "14/12". */
export function rotuloSemana(semana: string): string {
  return `${semana.slice(8, 10)}/${semana.slice(5, 7)}`;
}
