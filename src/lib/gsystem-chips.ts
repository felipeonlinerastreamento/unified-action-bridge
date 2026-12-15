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
