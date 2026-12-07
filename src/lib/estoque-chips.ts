// Estoque › Chips: leitura da planilha de chips (exportação do GSystem) e regras do vínculo. Puro e testado.

export type ChipPlanilha = {
  iccid: string;
  numero: string | null;
  status: string | null;
  fornecedor: string | null;
  operadora: string | null;
  apn: string | null;
  plano: string | null;
  observacao: string | null;
  data_ativacao: string | null;
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

const COLUNAS: Record<keyof ChipPlanilha, string[]> = {
  iccid: ["iccid", "chip", "simcard"],
  numero: ["numero", "linha", "telefone", "msisdn"],
  status: ["status", "situacao"],
  fornecedor: ["fornecedor"],
  operadora: ["operadora"],
  apn: ["apn"],
  plano: ["plano"],
  observacao: ["observacao", "obs", "observacoes"],
  data_ativacao: ["datadeativacao", "dataativacao", "ativacao", "dtativacao"],
};

/** Índice de cada campo nos títulos da planilha (sem acento, maiúscula ou espaço). */
export function mapearColunas(titulos: unknown[]): Partial<Record<keyof ChipPlanilha, number>> {
  const norm = titulos.map((t) => semAcento(String(t ?? "")));
  const out: Partial<Record<keyof ChipPlanilha, number>> = {};
  for (const [campo, nomes] of Object.entries(COLUNAS) as [keyof ChipPlanilha, string[]][]) {
    const i = norm.findIndex((t) => nomes.includes(t));
    if (i >= 0) out[campo] = i;
  }
  return out;
}

/** Data em AAAA-MM-DD a partir de "2026-10-19 00:00:00", "19/10/2026" ou Date. */
export function lerData(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${ano}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

const texto = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, 200) : null;
};

/** Lê as linhas (primeira linha = títulos). Linhas sem ICCID válido vão para `ignoradas`. */
export function lerPlanilhaChips(matriz: unknown[][]): { chips: ChipPlanilha[]; ignoradas: number; faltando: string[] } {
  const [titulos = [], ...linhas] = matriz;
  const col = mapearColunas(titulos as unknown[]);
  if (col.iccid == null) return { chips: [], ignoradas: linhas.length, faltando: ["ICCID"] };
  const porIccid = new Map<string, ChipPlanilha>();
  let ignoradas = 0;
  for (const l of linhas) {
    const get = (c: keyof ChipPlanilha) => (col[c] == null ? null : (l as unknown[])[col[c] as number]);
    const iccid = String(get("iccid") ?? "").replace(/\D/g, "");
    if (iccid.length < 8 || iccid.length > 22) { if (l.some((x) => String(x ?? "").trim())) ignoradas++; continue; }
    porIccid.set(iccid, {
      iccid,
      numero: texto(get("numero")),
      status: texto(get("status")),
      fornecedor: texto(get("fornecedor")),
      operadora: texto(get("operadora")),
      apn: texto(get("apn")),
      plano: texto(get("plano")),
      observacao: texto(get("observacao")),
      data_ativacao: lerData(get("data_ativacao")),
    });
  }
  const faltando = (Object.keys(COLUNAS) as (keyof ChipPlanilha)[]).filter((c) => col[c] == null).map((c) => c);
  return { chips: [...porIccid.values()], ignoradas, faltando };
}

/** Equipamento (do espelho do GSystem) em que o chip está, pelo ICCID ou pelos últimos 10 dígitos da linha. */
export function equipamentoDoChip<T extends { raw?: any }>(chip: { iccid: string; numero?: string | null }, equipamentos: T[]): T | null {
  const iccid = chip.iccid;
  const linha = String(chip.numero ?? "").replace(/\D/g, "").slice(-10);
  for (const e of equipamentos) {
    const c = String(e.raw?.Chip ?? "");
    if (!c) continue;
    const dig = c.replace(/\D/g, "");
    if (dig.includes(iccid) || (linha.length >= 10 && dig.endsWith(linha))) return e;
  }
  return null;
}
