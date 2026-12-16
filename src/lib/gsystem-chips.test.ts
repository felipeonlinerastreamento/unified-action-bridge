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

import { vinculosParaReplicar } from "./gsystem-chips";

test("escolhe os vínculos feitos no Gestão que o GSystem não guardou", () => {
  const h = (operacao: string, codigo: number, chip: string, created_at: string, sucesso = true) => ({ operacao, equipamento_codigo: String(codigo), chip, sucesso, created_at, user_id: "u1" });
  const historico = [
    h("vincular_chip", 2009, "89550531270012096801", "2026-12-08T13:00:00Z"),
    h("vincular_chip", 2009, "89550534160012431156", "2026-12-08T19:00:00Z"),
    h("vincular_chip", 2124, "89550531270012096801", "2026-12-09T12:00:00Z"),
    h("vincular_chip", 15, "8955680000000044645", "2026-12-15T14:57:00Z"),
    h("vincular_chip", 4789, "89550534270008493548", "2026-12-11T16:53:00Z"),
    h("vincular_chip", 700, "89550500000000000001", "2026-12-10T10:00:00Z"),
    h("replicar_chip", 700, "89550500000000000001", "2026-12-16T21:00:00Z", false),
    h("vincular_chip", 800, "89550500000000000002", "2026-12-10T10:00:00Z"),
    h("desvincular_chip", 800, "89550500000000000002", "2026-12-11T10:00:00Z"),
    h("kit_adicionar", 900, "x", "2026-12-16T10:00:00Z"),
  ];
  const espelho = new Map([
    ["2009", { chip: null }], ["2124", { chip: null }], ["15", { chip: null }],
    ["4789", { chip: "89550534270008493548 - (21) 9687-77786" }], ["700", { chip: null }], ["800", { chip: null }],
  ]);
  const livre = { gsystem_status: "Sem_Equipamento", gsystem_codigo: 1 };
  const chips = new Map([
    ["89550534160012431156", livre], ["89550531270012096801", livre], ["8955680000000044645", livre],
    ["89550534270008493548", { gsystem_status: "Com_Equipamento", gsystem_codigo: 2 }], ["89550500000000000001", livre], ["89550500000000000002", livre],
  ]);
  expect(vinculosParaReplicar(historico, espelho, chips).map((x) => `${x.codigo}:${x.iccid}`).sort()).toEqual([
    "15:8955680000000044645", "2009:89550534160012431156", "2124:89550531270012096801",
  ]);
  // chip já no GSystem com equipamento não entra
  chips.set("8955680000000044645", { gsystem_status: "Com_Equipamento", gsystem_codigo: 3 });
  expect(vinculosParaReplicar(historico, espelho, chips).some((x) => x.codigo === "15")).toBe(false);
});
