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

import { detalheTemChip, tentativasVinculoChip, chipsDoDetalhe } from "./gsystem-chips";

test("confere se o chip ficou no detalhe do equipamento", () => {
  const chip = { iccid: "89550534160012431156", codigo: 3828 };
  expect(detalheTemChip({ Chip: "89550534160012431156 - (11) 9478-16797" }, chip)).toBe(true);
  expect(detalheTemChip({ Chip: null, Status: "Sem_Chip" }, chip)).toBe(false);
  expect(detalheTemChip({ ChipKey: 3828 }, chip)).toBe(true);
  expect(detalheTemChip({ Chip: { Codigo: 3828, ICCID: "x" } }, chip)).toBe(true);
  expect(detalheTemChip({ Chip: "8955053416001243" }, chip)).toBe(false);
  expect(detalheTemChip(null, chip)).toBe(false);
  expect(chipsDoDetalhe({ Chip: "1 - (11)", Serie: "x", ChipKey: 5 })).toEqual(["1 - (11)", "5"]);
});

test("monta as tentativas do PUT na ordem certa", () => {
  const base = { Codigo: 2009, Chip: null, ChipKey: null, Status: "Sem_Chip" };
  const t = tentativasVinculoChip(base, { iccid: "8955 0534", codigo: 3828 });
  expect(t.length).toBe(3);
  expect([t[0].ChipKey, t[0].Chip]).toEqual([3828, "89550534"]);
  expect(t[1].Chip).toBe(3828);
  expect(t[2].Chip).toBe("89550534");
  expect(tentativasVinculoChip({ Chip: null }, { iccid: "123", codigo: null }).map((x) => x.Chip)).toEqual(["123"]);
  expect(tentativasVinculoChip({ Chip: null }, { iccid: "123", codigo: 7 }).length).toBe(2);
});
