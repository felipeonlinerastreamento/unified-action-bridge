// Pure rules for configurable tables: per-column filters, column visibility
// and export rows. No React or browser APIs here so it stays testable.

export type CellValue = string | number | boolean | null | undefined;

export type TableColumn<T> = {
  id: string;
  label: string;
  /** Raw value used for filtering, sorting distinct values and export. */
  value: (row: T) => CellValue;
  /** Hidden until the user turns it on in the column picker. */
  defaultHidden?: boolean;
  /** Set false for action columns that must not be filtered or exported. */
  data?: boolean;
  /**
   * Coluna de número ou data: o filtro ganha "de/até". Datas são comparadas como texto ISO (aaaa-mm-dd);
   * números como número. `range` dá o valor comparado (padrão: `value`).
   */
  kind?: "number" | "date";
  range?: (row: T) => number | string | null | undefined;
  /**
   * Valor usado só para classificar, quando `value` é texto formatado (ex.: data "dd/mm/aaaa" → ISO).
   * Não muda filtro nem exportação. Padrão: `value`.
   */
  ordem?: (row: T) => number | string | null | undefined;
  /** Texto mostrado na lista de valores do filtro (ex.: data ISO → dd/mm/aaaa). Não muda o valor filtrado. */
  optionLabel?: (key: string) => string;
};

/** `text` = "contém"; `values` = lista marcada (undefined = todos); `de`/`ate` = faixa (número ou data ISO). */
export type ColumnFilter = { text?: string; values?: string[]; de?: string; ate?: string };
export type ColumnFilters = Record<string, ColumnFilter | undefined>;

export const EMPTY_LABEL = "(Vazio)";

export function cellText(v: CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  return String(v).trim();
}

export function normalize(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** Só letras e números (placa "ABC-1D23" = "abc1d23", telefone, CPF…). */
function compacto(s: string): string {
  return normalize(s).replace(/[^a-z0-9]/g, "");
}

/** "Contém" sem diferenciar acento, maiúscula nem pontuação (hífen, espaço, ponto). */
export function contemTexto(valor: string, busca: string): boolean {
  if (normalize(valor).includes(normalize(busca))) return true;
  const b = compacto(busca);
  return b.length > 0 && compacto(valor).includes(b);
}

/** Value shown/selected in the checkbox list for a cell. */
export function optionKey(v: CellValue): string {
  const t = cellText(v);
  return t === "" ? EMPTY_LABEL : t;
}

/**
 * Valores marcados ao aplicar o filtro da lista (como no Excel): com algo digitado em "Buscar valor…",
 * vale só o que bate com a busca e está marcado; sem busca, todos marcados = sem filtro (undefined).
 * Busca sem nenhum valor parecido vira filtro "contém" (`texto`).
 */
export function valoresAoAplicar(
  opcoes: { value: string }[],
  marcados: Set<string>,
  busca: string,
  rotulo: (v: string) => string = (v) => v,
): { values?: string[]; texto?: string } {
  const b = busca.trim();
  if (!b) {
    const todos = opcoes.every((o) => marcados.has(o.value));
    return todos || marcados.size === 0 ? {} : { values: [...marcados] };
  }
  const batem = opcoes.filter((o) => contemTexto(o.value, b) || contemTexto(rotulo(o.value), b));
  if (!batem.length) return { texto: b };
  return { values: batem.filter((o) => marcados.has(o.value)).map((o) => o.value) };
}

const preenchido = (s: string | undefined) => !!(s && s.trim());

export function isFilterActive(f: ColumnFilter | undefined): boolean {
  if (!f) return false;
  return !!(f.text && f.text.trim()) || Array.isArray(f.values) || preenchido(f.de) || preenchido(f.ate);
}

/** Número digitado no padrão brasileiro ("1.234,5") ou com ponto decimal ("1234.5"). */
export function numeroDigitado(s: string): number | null {
  const t = s.trim().replace(/\s/g, "");
  if (!t) return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : null;
}

/** Valor dentro da faixa de/até (inclusiva). Vazio fica de fora quando há faixa. */
export function dentroDaFaixa(v: number | string | null | undefined, f: ColumnFilter | undefined, kind: "number" | "date"): boolean {
  if (!f || (!preenchido(f.de) && !preenchido(f.ate))) return true;
  if (v === null || v === undefined || v === "") return false;
  if (kind === "number") {
    const n = typeof v === "number" ? v : numeroDigitado(String(v));
    if (n === null || !Number.isFinite(n)) return false;
    const de = preenchido(f.de) ? numeroDigitado(f.de!) : null;
    const ate = preenchido(f.ate) ? numeroDigitado(f.ate!) : null;
    return (de === null || n >= de) && (ate === null || n <= ate);
  }
  const d = String(v).slice(0, 10);
  return (!preenchido(f.de) || d >= f.de!.trim()) && (!preenchido(f.ate) || d <= f.ate!.trim());
}

function passaColuna<T>(row: T, c: TableColumn<T>, f: ColumnFilter | undefined): boolean {
  if (!matchesFilter(c.value(row), f)) return false;
  if (c.kind) {
    const v = c.range ? c.range(row) : c.value(row);
    if (!dentroDaFaixa(typeof v === "boolean" ? null : v, f, c.kind)) return false;
  }
  return true;
}

export function activeFilterCount(filters: ColumnFilters): number {
  return Object.values(filters).filter(isFilterActive).length;
}

export function matchesFilter(v: CellValue, f: ColumnFilter | undefined): boolean {
  if (!isFilterActive(f)) return true;
  const text = cellText(v);
  if (f!.text && f!.text.trim() && !contemTexto(text, f!.text)) return false;
  if (Array.isArray(f!.values) && !f!.values.includes(optionKey(v))) return false;
  return true;
}

/** Keeps rows that pass every active column filter (AND between columns). */
export function applyColumnFilters<T>(
  rows: T[],
  columns: TableColumn<T>[],
  filters: ColumnFilters,
  skipColumnId?: string,
): T[] {
  const active = columns.filter((c) => c.id !== skipColumnId && c.data !== false && isFilterActive(filters[c.id]));
  if (!active.length) return rows;
  return rows.filter((r) => active.every((c) => passaColuna(r, c, filters[c.id])));
}

/**
 * Distinct options for a column's checkbox list, counted over rows that pass
 * the OTHER columns' filters (like Excel), sorted with "(Vazio)" last.
 */
export function distinctOptions<T>(
  rows: T[],
  columns: TableColumn<T>[],
  filters: ColumnFilters,
  columnId: string,
): { value: string; count: number }[] {
  const col = columns.find((c) => c.id === columnId);
  if (!col) return [];
  const base = applyColumnFilters(rows, columns, filters, columnId);
  const counts = new Map<string, number>();
  for (const r of base) {
    const k = optionKey(col.value(r));
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => {
      if (a.value === EMPTY_LABEL) return 1;
      if (b.value === EMPTY_LABEL) return -1;
      return a.value.localeCompare(b.value, "pt-BR", { numeric: true, sensitivity: "base" });
    });
}

export type OrdemTabela = { coluna: string; direcao: "asc" | "desc" };
export type TipoOrdem = "texto" | "numero" | "data";

const ALFABETO = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/** Valor comparado na classificação; vazio e "—" viram null (sempre no fim da lista). */
function chaveOrdem<T>(c: TableColumn<T>, row: T): number | string | null {
  const v = c.ordem ? c.ordem(row) : c.value(row);
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = cellText(v);
  return t === "" || t === "—" ? null : t;
}

function compararChaves(a: number | string | null, b: number | string | null, sinal: 1 | -1): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return (a - b) * sinal;
  return ALFABETO.compare(String(a), String(b)) * sinal;
}

/** Texto, número ou data: decide os nomes das opções ("A a Z", "Maior para o menor", "Mais recente primeiro"). */
export function tipoOrdem<T>(c: TableColumn<T>, rows: T[]): TipoOrdem {
  if (c.kind) return c.kind === "number" ? "numero" : "data";
  for (const r of rows) {
    const k = chaveOrdem(c, r);
    if (k === null) continue;
    return typeof k === "number" ? "numero" : /^\d{4}-\d{2}(-\d{2})?/.test(k) && c.ordem ? "data" : "texto";
  }
  return "texto";
}

export const OPCOES_ORDEM: Record<TipoOrdem, { direcao: OrdemTabela["direcao"]; label: string }[]> = {
  texto: [{ direcao: "asc", label: "A a Z" }, { direcao: "desc", label: "Z a A" }],
  numero: [{ direcao: "desc", label: "Maior para o menor" }, { direcao: "asc", label: "Menor para o maior" }],
  data: [{ direcao: "desc", label: "Mais recente primeiro" }, { direcao: "asc", label: "Mais antiga primeiro" }],
};

/**
 * Linhas classificadas pela coluna, sem mexer na lista recebida: alfabeto sem diferenciar acento nem
 * maiúscula, número como número, data como data e vazio sempre no fim. Empate mantém a ordem recebida.
 */
export function ordenarLinhas<T>(rows: T[], columns: TableColumn<T>[], ordem: OrdemTabela | null | undefined): T[] {
  const c = ordem && columns.find((x) => x.id === ordem.coluna && x.data !== false);
  if (!c) return rows;
  const sinal = ordem.direcao === "desc" ? -1 : 1;
  return rows.map((row) => ({ row, k: chaveOrdem(c, row) })).sort((a, b) => compararChaves(a.k, b.k, sinal)).map((x) => x.row);
}

/** Ordem alfabética para listas que não são tabela (cartões, painéis). */
export function ordenarPorNome<T>(rows: T[], nome: (row: T) => string | null | undefined): T[] {
  return ordenarLinhas(rows, [{ id: "nome", label: "", value: nome }], { coluna: "nome", direcao: "asc" });
}

export function defaultVisibleIds<T>(columns: TableColumn<T>[]): string[] {
  return columns.filter((c) => !c.defaultHidden).map((c) => c.id);
}

/** Restores saved visibility, ignoring unknown ids and never returning zero data columns. */
export function resolveVisibleIds<T>(columns: TableColumn<T>[], saved: unknown): string[] {
  if (!Array.isArray(saved)) return defaultVisibleIds(columns);
  const known = new Set(columns.map((c) => c.id));
  const ids = saved.filter((x): x is string => typeof x === "string" && known.has(x));
  const hasData = columns.some((c) => c.data !== false && ids.includes(c.id));
  return hasData ? ids : defaultVisibleIds(columns);
}

/** Header row + data rows with only visible data columns, in column order. */
export function buildExportSheet<T>(
  rows: T[],
  columns: TableColumn<T>[],
  visibleIds: string[],
): { headers: string[]; rows: (string | number)[][] } {
  const cols = columns.filter((c) => c.data !== false && visibleIds.includes(c.id));
  return {
    headers: cols.map((c) => c.label),
    rows: rows.map((r) =>
      cols.map((c) => {
        const v = c.value(r);
        return typeof v === "number" && Number.isFinite(v) ? v : cellText(v);
      }),
    ),
  };
}
