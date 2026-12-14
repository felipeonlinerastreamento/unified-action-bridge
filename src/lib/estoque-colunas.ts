// Colunas do equipamento (dados do GSystem + o que o Gestão junta: placa, fornecedor e operadora do chip,
// acessórios). As abas do Estoque usam a mesma lista, para todas terem as mesmas colunas.
import type { CellValue, TableColumn } from "./table-columns";
import { separarChip } from "./chip-fornecedor";

/** Linha do espelho do GSystem já completada pelo Gestão. */
export type LinhaEquipamento = {
  codigo: number;
  serie: string | null;
  equipamento: string | null;
  raw: any;
  placa?: string | null;
  clienteVeiculo?: string | null;
  fornecedorChip?: string;
  operadoraChip?: string;
  acessorios?: string;
};

export function nomeTecnico(t: unknown): string {
  if (!t) return "";
  if (typeof t === "string") return t;
  const o = t as any;
  return String(o.DisplayName ?? o.Nome ?? o.Name ?? "");
}

/** "Parametros" do GSystem: objeto ou texto JSON. */
export function parametrosDe(raw: any): Record<string, unknown> {
  const p = raw?.Parametros;
  if (!p) return {};
  if (typeof p === "object") return p as Record<string, unknown>;
  try {
    const o = JSON.parse(String(p));
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

/** Data ISO do GSystem ("2024-02-05T00:00:00") em dd/mm/aaaa; outro texto passa igual. */
export function dataGsystem(v: unknown): string {
  const s = String(v ?? "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
}

function valorBR(v: unknown): string {
  const s = String(v ?? "").trim();
  if (s === "") return "";
  const n = Number(s);
  return Number.isFinite(n) ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : s;
}

type Def = { id: string; label: string; v: (r: LinhaEquipamento) => CellValue; oculta?: boolean };

const param = (nome: string) => (r: LinhaEquipamento) => {
  const v = parametrosDe(r.raw)[nome];
  return v == null ? "" : String(v);
};

/** Todas as colunas do equipamento, na ordem da aba Equipamentos e Chips; os parâmetros do GSystem vêm depois. */
export const DEFS_EQUIPAMENTO: Def[] = [
  { id: "cliente", label: "Cliente", v: (r) => r.raw?.Cliente ?? r.clienteVeiculo ?? r.raw?.Empresa },
  { id: "placa", label: "Placa", v: (r) => r.placa ?? r.raw?.Placa },
  { id: "status", label: "Status", v: (r) => r.raw?.Status },
  { id: "equipamento", label: "Equipamento", v: (r) => r.equipamento ?? r.raw?.Equipamento ?? "" },
  { id: "serie", label: "Número de série", v: (r) => r.serie ?? r.raw?.Serie ?? "" },
  { id: "chip", label: "ICCID", v: (r) => separarChip(r.raw?.Chip).iccid },
  { id: "linha", label: "Número da linha", v: (r) => separarChip(r.raw?.Chip).numero },
  { id: "fornecedor_chip", label: "Fornecedor do chip", v: (r) => r.fornecedorChip || "" },
  { id: "operadora", label: "Operadora", v: (r) => r.operadoraChip || r.raw?.Operadora || "" },
  { id: "modelo", label: "Modelo", v: (r) => r.raw?.Modelo },
  { id: "acessorios", label: "Acessórios", v: (r) => r.acessorios || "" },
  { id: "plataforma", label: "Plataforma", v: (r) => r.raw?.Plataforma },
  { id: "tecnico", label: "Técnico", v: (r) => nomeTecnico(r.raw?.Tecnico) },
  { id: "observacao", label: "Observação", v: (r) => r.raw?.Observacao },
  { id: "fornecedor", label: "Fornecedor do equipamento", v: (r) => r.raw?.Fornecedor },
  { id: "estoque", label: "Estoque (local)", v: param("Estoque") },
  { id: "propriedade", label: "Propriedade", v: param("Propriedade") },
  { id: "data_aquisicao", label: "Data de aquisição", v: (r) => dataGsystem(parametrosDe(r.raw)["Data Aquisição"]) },
  { id: "nf_aquisicao", label: "NF de aquisição", v: param("NF Aquisição") },
  { id: "valor_aquisicao", label: "Valor de aquisição", v: (r) => valorBR(parametrosDe(r.raw)["Valor Aquisição"]) },
  { id: "plataforma_param", label: "Plataforma (parâmetro)", v: param("Plataforma*"), oculta: true },
  { id: "conferencia", label: "Conferência", v: param("Conferencia"), oculta: true },
  { id: "ult_movimentacao", label: "Últ. movimentação", v: (r) => dataGsystem(parametrosDe(r.raw)["Últ. Data Movimentação"]), oculta: true },
  { id: "obs_fornecedor", label: "Observação do fornecedor", v: param("Observação Fornecedor"), oculta: true },
  { id: "nf_devolucao", label: "NF de devolução", v: param("NF Devolução"), oculta: true },
  { id: "comunicacao", label: "Comunicação", v: (r) => r.raw?.Comunicacao, oculta: true },
  { id: "codigo", label: "Código no GSystem", v: (r) => r.codigo, oculta: true },
];

/**
 * Colunas do equipamento para uma tabela cuja linha é outra coisa (chip, disponibilidade…).
 * `de` acha o equipamento da linha; `sem` tira colunas que a tabela já tem; `prefixo` evita repetir ids;
 * `rotulos` troca o nome de alguma coluna (ex.: "Observação do equipamento").
 */
export function colunasEquipamento<T>(
  de: (linha: T) => LinhaEquipamento | null | undefined,
  opcoes: { sem?: string[]; prefixo?: string; rotulos?: Record<string, string>; ocultas?: string[] } = {},
): TableColumn<T>[] {
  const sem = new Set(opcoes.sem ?? []);
  const ocultas = new Set(opcoes.ocultas ?? []);
  const prefixo = opcoes.prefixo ?? "";
  return DEFS_EQUIPAMENTO.filter((d) => !sem.has(d.id)).map((d) => ({
    id: prefixo + d.id,
    label: opcoes.rotulos?.[d.id] ?? d.label,
    value: (linha: T) => {
      const r = de(linha);
      return r ? d.v(r) : "";
    },
    ...(d.oculta || ocultas.has(d.id) ? { defaultHidden: true } : {}),
  }));
}
