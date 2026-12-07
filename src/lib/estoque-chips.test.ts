import { describe, expect, test } from "bun:test";
import { equipamentoDoChip, lerData, lerPlanilhaChips } from "./estoque-chips";

describe("planilha de chips", () => {
  const matriz = [
    ["ICCID", "Número", "Status", "Fornecedor", "Equipamento", "Operadora", "APN", "Plano", "Observação", "Data de Ativação"],
    ["8955680000000408031", "(15) 91010-7831", "Sem Equipamento", "1nce", "", "1NCE", "", "", "", ""],
    ["89550534150041952207", "(19) 98963-3618", "Sem Equipamento", "Allcom", "", "Claro", "allcom.br", "20MB", "Pedido 1", "2026-10-19 00:00:00"],
    ["", "", "", "", "", "", "", "", "", ""],
    ["abc", "x", "", "", "", "", "", "", "", ""],
  ];
  test("lê os campos pedidos", () => {
    const r = lerPlanilhaChips(matriz);
    expect(r.chips.length).toBe(2);
    expect(r.ignoradas).toBe(1);
    expect(r.chips[1]).toEqual({
      iccid: "89550534150041952207", numero: "(19) 98963-3618", status: "Sem Equipamento", fornecedor: "Allcom",
      operadora: "Claro", apn: "allcom.br", plano: "20MB", observacao: "Pedido 1", data_ativacao: "2026-10-19",
    });
  });
  test("datas", () => {
    expect(lerData("19/10/2026")).toBe("2026-10-19");
    expect(lerData("")).toBeNull();
  });
  test("sem ICCID", () => {
    expect(lerPlanilhaChips([["Número"], ["1"]]).faltando).toContain("ICCID");
  });
  test("equipamento do chip", () => {
    const eqs = [{ raw: { Chip: "89550537100002356408 - (11) 99206-8333" } }, { raw: { Chip: "" } }];
    expect(equipamentoDoChip({ iccid: "89550537100002356408" }, eqs)).toBe(eqs[0]);
    expect(equipamentoDoChip({ iccid: "1", numero: "(11) 99206-8333" }, eqs)).toBe(eqs[0]);
    expect(equipamentoDoChip({ iccid: "123456789" }, eqs)).toBeNull();
  });
});
