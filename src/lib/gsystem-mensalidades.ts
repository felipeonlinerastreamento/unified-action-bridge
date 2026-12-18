/**
 * Regras puras da consulta de mensalidade por placa no GSystem (só leitura).
 * O cadastro do veículo (GET /veiculos) traz Cliente, Plano, Periodicidade, DiaVencimento e Mensalidade;
 * os nomes e formatos variam (texto ou objeto, número ou "79,90"), então as conversões ficam aqui, testadas
 * em gsystem-mensalidades.test.ts.
 */
import { normalizePlate } from "@/lib/estoque-kpis";

export type LinhaMensalidade = {
  placa: string;
  mensalidade: number | null;
  periodicidade: string | null;
  plano: string | null;
  dia_vencimento: number | null;
  status: string | null;
  cliente: string | null;
  veiculo_codigo: string | null;
};

const texto = (x: any): string | null => {
  if (x == null) return null;
  if (typeof x === "object") return String(x.DisplayName ?? x.Nome ?? x.Descricao ?? x.Codigo ?? "").trim() || null;
  return String(x).trim() || null;
};

/** "79,90", "1.079,90", 79.9 → número; vazio ou inválido → null. */
export function valorMensalidade(x: any): number | null {
  if (x == null || x === "") return null;
  if (typeof x === "number") return Number.isFinite(x) ? Math.round(x * 100) / 100 : null;
  let s = String(x).replace(/[^\d,.-]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) && s !== "" ? Math.round(n * 100) / 100 : null;
}

export function linhaMensalidade(v: any): LinhaMensalidade {
  const dia = Number(v?.DiaVencimento);
  return {
    placa: normalizePlate(String(v?.Placa ?? "")),
    mensalidade: valorMensalidade(v?.Mensalidade ?? v?.ValorMensalidade ?? v?.ValorMensal),
    periodicidade: texto(v?.Periodicidade),
    plano: texto(v?.Plano),
    dia_vencimento: Number.isInteger(dia) && dia > 0 ? dia : null,
    status: texto(v?.Status),
    cliente: texto(v?.Cliente),
    veiculo_codigo: v?.Codigo != null ? String(v.Codigo) : null,
  };
}

/** Chave de nome para comparar clientes: sem acento, caixa, pontuação e sufixos societários. */
export function chaveNome(s: string | null | undefined): string {
  return String(s ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(ltda|me|epp|eireli|sa|s a|s\/a)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** O veículo pertence ao cliente? Pelo código do GSystem quando o Cliente vem como objeto, senão pelo nome. */
export function veiculoDoCliente(v: any, alvo: { key?: string | null; nome?: string | null }): boolean {
  const c = v?.Cliente;
  if (c && typeof c === "object" && alvo.key && c.Codigo != null) return String(c.Codigo) === String(alvo.key);
  const nome = chaveNome(texto(c));
  const alvoNome = chaveNome(alvo.nome);
  return !!nome && !!alvoNome && nome === alvoNome;
}

/** Placas únicas (a mesma placa pode ter cadastro antigo e atual): fica o ativo, depois o com mensalidade. */
export function resumoMensalidades(linhas: LinhaMensalidade[]) {
  const inativo = (l: LinhaMensalidade) => /inativ|cancel|exclu|desativ/i.test(l.status ?? "");
  const porPlaca = new Map<string, LinhaMensalidade>();
  for (const l of linhas) {
    if (!l.placa) continue;
    const atual = porPlaca.get(l.placa);
    const nota = (x: LinhaMensalidade) => (inativo(x) ? 0 : 10) + (x.mensalidade != null ? 1 : 0);
    if (!atual || nota(l) > nota(atual)) porPlaca.set(l.placa, l);
  }
  // Ativas primeiro, depois por placa.
  const placas = [...porPlaca.values()].sort((a, b) => Number(inativo(a)) - Number(inativo(b)) || a.placa.localeCompare(b.placa));
  const ativas = placas.filter((l) => !inativo(l));
  const total = Math.round(ativas.reduce((s, l) => s + (l.mensalidade ?? 0), 0) * 100) / 100;
  return {
    placas,
    total_mensal_ativas: total,
    qtd_ativas: ativas.length,
    sem_valor: ativas.filter((l) => l.mensalidade == null).map((l) => l.placa),
  };
}
