import { describe, expect, test } from "bun:test";
import { linhaDoChipGsystem, rotuloStatusChip, semIccidRepetido } from "./gsystem-chips";

describe("chips do GSystem", () => {
  test("converte o chip da API", () => {
    expect(linhaDoChipGsystem({
      Codigo: "2", ICCID: "89550532010058535000", Numero: "(18) 99118-0018", ValorMensal: "0",
      Fornecedor: "Allcom", Equipamento: "99957", Operadora: "Claro", APN: "allcom.br", Status: "Com_Equipamento", Empresa: null,
    })).toEqual({
      iccid: "89550532010058535000", numero: "(18) 99118-0018", status: "Vinculado", fornecedor: "Allcom",
      operadora: "Claro", apn: "allcom.br", gsystem_codigo: 2, gsystem_status: "Com_Equipamento",
      equipamento_gsystem: "99957", valor_mensal: null, empresa: null,
    });
  });
  test("status no vocabulário da aba Chips", () => {
    expect(rotuloStatusChip("Sem_Equipamento")).toBe("Sem Equipamento");
    expect(rotuloStatusChip("Bloqueado")).toBe("Bloqueado");
    expect(rotuloStatusChip("Outro_Status")).toBe("Outro Status");
    expect(rotuloStatusChip(null)).toBeNull();
  });
  test("ICCID inválido fica de fora; valor mensal com vírgula", () => {
    expect(linhaDoChipGsystem({ ICCID: "abc" })).toBeNull();
    expect(linhaDoChipGsystem({ ICCID: null })).toBeNull();
    expect(linhaDoChipGsystem({ ICCID: "8955 0532 0100 5853", ValorMensal: "12,50" })?.valor_mensal).toBe(12.5);
  });
  test("ICCID repetido fica uma vez só", () => {
    const a = linhaDoChipGsystem({ ICCID: "89550532010058535000", Status: "Bloqueado" })!;
    const b = linhaDoChipGsystem({ ICCID: "89550532010058535000", Status: "Cancelado" })!;
    expect(semIccidRepetido([a, b]).map((x) => x.status)).toEqual(["Cancelado"]);
  });
});
