// Chips do GSystem (GET /chips) → linhas de estoque_chips. Regras puras (testadas em gsystem-chips.test.ts).

/** Status do chip no GSystem → texto mostrado na aba Chips (mesmo vocabulário da planilha antiga). */
export const STATUS_CHIP_GSYSTEM: Record<string, string> = {
  Com_Equipamento: "Vinculado",
  Sem_Equipamento: "Sem Equipamento",
  Cancelado: "Cancelado",
  Bloqueado: "Bloqueado",
  Descartado: "Descartado",
};

export function rotuloStatusChip(status: string | null | undefined): string | null {
  if (!status) return null;
  return STATUS_CHIP_GSYSTEM[status] ?? status.replace(/_/g, " ");
}

export type ChipGsystem = {
  Codigo?: number | string | null;
  ICCID?: string | null;
  Numero?: string | null;
  ValorMensal?: number | string | null;
  Status?: string | null;
  Empresa?: string | null;
  Fornecedor?: string | null;
  Operadora?: string | null;
  APN?: string | null;
  Equipamento?: string | null;
};

export type LinhaChipSync = {
  iccid: string;
  numero: string | null;
  status: string | null;
  fornecedor: string | null;
  operadora: string | null;
  apn: string | null;
  gsystem_codigo: number | null;
  gsystem_status: string | null;
  equipamento_gsystem: string | null;
  valor_mensal: number | null;
  empresa: string | null;
};

const txt = (v: unknown) => {
  const s = v == null ? "" : String(v).trim();
  return s ? s : null;
};

/** Converte um chip da API; devolve null quando o ICCID não é válido para o cadastro (8 a 22 dígitos). */
export function linhaDoChipGsystem(c: ChipGsystem): LinhaChipSync | null {
  const iccid = String(c.ICCID ?? "").replace(/\D/g, "");
  if (!/^\d{8,22}$/.test(iccid)) return null;
  const codigo = Number(c.Codigo);
  const valor = Number(String(c.ValorMensal ?? "").replace(",", "."));
  return {
    iccid,
    numero: txt(c.Numero),
    status: rotuloStatusChip(txt(c.Status)),
    fornecedor: txt(c.Fornecedor),
    operadora: txt(c.Operadora),
    apn: txt(c.APN),
    gsystem_codigo: Number.isFinite(codigo) && codigo > 0 ? codigo : null,
    gsystem_status: txt(c.Status),
    equipamento_gsystem: txt(c.Equipamento),
    valor_mensal: Number.isFinite(valor) && valor > 0 ? valor : null,
    empresa: txt(c.Empresa),
  };
}

/** Mesma ICCID repetida na API: fica a última. */
export function semIccidRepetido(linhas: LinhaChipSync[]): LinhaChipSync[] {
  const m = new Map<string, LinhaChipSync>();
  for (const l of linhas) m.set(l.iccid, l);
  return [...m.values()];
}

// ------------------------------------------------------------------ vínculo chip × equipamento (PUT /equipamentos)
// O PUT pode responder OK sem gravar o chip (vínculos de dez/2026 que voltaram "Sem_Chip" na sincronização),
// então o vínculo confere o detalhe depois de cada tentativa e só dá sucesso quando o chip aparece lá.

const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/** Texto de todos os campos de chip do detalhe do equipamento (Chip, ChipKey, ChipCodigo, objeto Chip...). */
export function chipsDoDetalhe(detalhe: Record<string, unknown> | null | undefined): string[] {
  if (!detalhe || typeof detalhe !== "object") return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(detalhe)) {
    if (!/chip|iccid/i.test(k) || v == null || v === "") continue;
    out.push(typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  return out;
}

/** O detalhe mostra o chip? Pelo ICCID (ou parte final, ≥ 10 dígitos) ou pelo código do chip num campo de chave. */
export function detalheTemChip(detalhe: Record<string, unknown> | null | undefined, chip: { iccid: string; codigo?: number | null }): boolean {
  const iccid = digitos(chip.iccid);
  if (!detalhe) return false;
  for (const [k, v] of Object.entries(detalhe)) {
    if (!/chip|iccid/i.test(k) || v == null || v === "") continue;
    const texto = typeof v === "object" ? JSON.stringify(v) : String(v);
    if (iccid.length >= 10 && digitos(texto).includes(iccid.slice(-Math.min(iccid.length, 19)))) return true;
    if (chip.codigo != null && /key|codigo|id$/i.test(k) && digitos(texto) === String(chip.codigo)) return true;
    if (chip.codigo != null && typeof v === "object" && digitos((v as any).Codigo ?? (v as any).Key ?? (v as any).Id) === String(chip.codigo)) return true;
  }
  return false;
}

/**
 * Corpos do PUT para tentar, em ordem: campos de chave do chip (ChipKey/ChipCodigo/ChipId) com o código e Chip com o
 * ICCID; Chip com o código do chip no GSystem; Chip com o ICCID (o formato antigo). Sem código, só o ICCID.
 */
export function tentativasVinculoChip(base: Record<string, unknown>, chip: { iccid: string; codigo?: number | null }): Record<string, unknown>[] {
  const iccid = digitos(chip.iccid);
  const out: Record<string, unknown>[] = [];
  const chaves = Object.keys(base).filter((k) => /^chip.*(key|codigo|id)$/i.test(k));
  if (chip.codigo != null) {
    if (chaves.length) out.push({ ...base, ...Object.fromEntries(chaves.map((k) => [k, chip.codigo])), Chip: iccid });
    out.push({ ...base, Chip: chip.codigo });
  }
  out.push({ ...base, Chip: iccid });
  return out;
}
