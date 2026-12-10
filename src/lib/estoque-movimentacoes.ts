/**
 * Últimas movimentações de um item do estoque (equipamento, chip, veículo ou acessório).
 * Junta três fontes numa linha do tempo única, mais recente primeiro:
 * - gsystem_vinculos_historico (vínculos, chips, kit de acessórios);
 * - estoque_disponibilidade_eventos (mudança de situação física, por série);
 * - accessory_entradas (entradas de acessórios no estoque).
 */
import { rotuloSituacao } from "@/lib/disponibilidade";

export type ItemRef = {
  titulo: string;
  subtitulo?: string | null;
  codigo?: string | number | null;
  serie?: string | null;
  /** Um ou mais números do chip (ICCID e linha). */
  chip?: string | null | (string | null | undefined)[];
  placa?: string | null;
  acessorioId?: string | null;
  acessorioNome?: string | null;
};

export type Movimentacao = {
  id: string;
  data: string;
  tipo: string;
  detalhe: string;
  usuario: string | null;
  origem: "vinculo" | "situacao" | "entrada";
  falhou?: boolean;
};

const LABEL_VINCULO: Record<string, string> = {
  vincular: "Vinculado ao veículo",
  desvincular: "Desvinculado do veículo",
  kit_adicionar: "Kit: acessório adicionado",
  kit_remover: "Kit: acessório removido",
  vincular_chip: "Chip vinculado",
  desvincular_chip: "Chip desvinculado",
};

const limpo = (v: unknown) => String(v ?? "").trim();

/** Valor seguro para o filtro .or() do PostgREST (entre aspas, sem aspas/barras internas). */
export function valorFiltro(v: unknown): string {
  return `"${limpo(v).replace(/["\\]/g, "")}"`;
}

/** Placa sem hífen e com hífen (ABC1234 / ABC-1234), para achar nos dois formatos. */
export function variantesPlaca(p: unknown): string[] {
  const n = limpo(p).toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!n) return [];
  return n.length === 7 ? [n, `${n.slice(0, 3)}-${n.slice(3)}`] : [n];
}

/** Filtro .or() para gsystem_vinculos_historico; null quando o item não tem nada para procurar. */
export function filtroVinculos(ref: ItemRef): string | null {
  const partes: string[] = [];
  const codigo = limpo(ref.codigo);
  if (/^\d+$/.test(codigo)) partes.push(`equipamento_codigo.eq.${codigo}`);
  if (limpo(ref.serie)) partes.push(`equipamento_serie.eq.${valorFiltro(ref.serie)}`);
  const chips = new Set((Array.isArray(ref.chip) ? ref.chip : [ref.chip]).map(limpo).filter(Boolean));
  for (const c of chips) partes.push(`chip.eq.${valorFiltro(c)}`);
  for (const p of variantesPlaca(ref.placa)) partes.push(`placa.eq.${valorFiltro(p)}`);
  if (limpo(ref.acessorioNome)) partes.push(`acessorios->>nome.eq.${valorFiltro(ref.acessorioNome)}`);
  return partes.length ? partes.join(",") : null;
}

export function deVinculos(rows: any[]): Movimentacao[] {
  return (rows ?? []).map((r) => {
    const a = r.acessorios as any;
    const det = [
      r.equipamento_codigo || r.equipamento_serie ? `Equip. ${[r.equipamento_codigo, r.equipamento_serie].filter(Boolean).join(" · ")}` : "",
      r.chip ? `Chip ${r.chip}` : "",
      r.placa ? `Placa ${r.placa}` : "",
      a?.nome ? `${a.nome}: ${a.de ?? 0} → ${a.para ?? 0}` : "",
      !r.sucesso && r.erro ? `Erro: ${r.erro}` : "",
    ].filter(Boolean).join(" · ");
    return {
      id: `v:${r.id}`,
      data: r.created_at,
      tipo: LABEL_VINCULO[r.operacao] ?? limpo(r.operacao),
      detalhe: det,
      usuario: r.user_name ?? null,
      origem: "vinculo" as const,
      falhou: r.sucesso === false,
    };
  });
}

export function deSituacao(rows: any[]): Movimentacao[] {
  return (rows ?? []).map((e) => ({
    id: `s:${e.id}`,
    data: e.created_at,
    tipo: `Situação: ${e.de ? `${rotuloSituacao(e.de)} → ` : ""}${rotuloSituacao(e.para)}`,
    detalhe: limpo(e.observacao),
    usuario: e.user_nome ?? null,
    origem: "situacao" as const,
  }));
}

export function deEntradas(rows: any[]): Movimentacao[] {
  return (rows ?? []).map((e) => ({
    id: `e:${e.id}`,
    data: e.criado_em ?? e.data_entrada,
    tipo: `Entrada de ${e.quantidade} un.`,
    detalhe: [
      `Saldo ${e.saldo_antes} → ${e.saldo_depois}`,
      e.nota_fiscal ? `NF ${e.nota_fiscal}` : "",
      e.fornecedor ? `Fornecedor ${e.fornecedor}` : "",
      e.observacao ? limpo(e.observacao) : "",
    ].filter(Boolean).join(" · "),
    usuario: e.criado_por_nome ?? null,
    origem: "entrada" as const,
  }));
}

/** Junta as listas, tira repetidos e devolve as mais recentes primeiro. */
export function juntarMovimentacoes(listas: Movimentacao[][], limite = 30): Movimentacao[] {
  const vistos = new Map<string, Movimentacao>();
  for (const l of listas) for (const m of l) if (m?.id && !vistos.has(m.id)) vistos.set(m.id, m);
  return [...vistos.values()]
    .sort((a, b) => (Date.parse(b.data) || 0) - (Date.parse(a.data) || 0))
    .slice(0, limite);
}

/**
 * Clique na linha deve ignorar botões, links, campos, menus e janelas abertas a partir dela
 * (o React propaga cliques de janelas em portal até a linha, mesmo fora dela na tela).
 */
export function cliqueEmControle(target: EventTarget | null, linha?: { contains: (n: any) => boolean } | null): boolean {
  if (linha && target && !linha.contains(target)) return true;
  const el = target as { closest?: (s: string) => unknown } | null;
  return !!el?.closest?.("button,a,input,select,textarea,label,[role=menuitem],[role=checkbox],[role=combobox],[role=dialog],[data-no-row-click]");
}
