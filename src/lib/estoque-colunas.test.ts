import { describe, expect, test } from "bun:test";
import { colunasEquipamento, dataGsystem, DEFS_EQUIPAMENTO, parametrosDe, type LinhaEquipamento } from "./estoque-colunas";

const linha: LinhaEquipamento = {
  codigo: 5122,
  serie: "CH8901603",
  equipamento: "867806072451166",
  placa: "ABC1D23",
  operadoraChip: "Vivo",
  raw: {
    Modelo: "G40 Pro",
    Status: "Vinculado",
    Tecnico: { DisplayName: "Calebe Costa" },
    Observacao: "trocado em 10/12",
    Fornecedor: "Allcom",
    Chip: "89550531010041617361 - (11) 9457-61052",
    Parametros: { "Data Aquisição": "2024-02-05T00:00:00", "Valor Aquisição": "927.5", Estoque: "TECNICO" },
  },
};

const valor = (id: string, l: LinhaEquipamento | null = linha) =>
  colunasEquipamento<LinhaEquipamento | null>((x) => x).find((c) => c.id === id)!.value(l);

describe("colunas do equipamento no estoque", () => {
  test("traz técnico, observação, chip e parâmetros do GSystem", () => {
    expect(valor("tecnico")).toBe("Calebe Costa");
    expect(valor("observacao")).toBe("trocado em 10/12");
    expect(valor("fornecedor")).toBe("Allcom");
    expect(valor("chip")).toBe("89550531010041617361");
    expect(valor("operadora")).toBe("Vivo");
    expect(valor("estoque")).toBe("TECNICO");
    expect(valor("data_aquisicao")).toBe("05/02/2024");
    expect(String(valor("valor_aquisicao"))).toContain("927,50");
  });

  test("linha sem equipamento fica vazia", () => {
    expect(valor("modelo", null)).toBe("");
  });

  test("sem, prefixo e rótulo", () => {
    const cols = colunasEquipamento<LinhaEquipamento>((x) => x, { sem: ["chip", "linha"], prefixo: "eq_", rotulos: { observacao: "Observação do equipamento" } });
    expect(cols.find((c) => c.id === "eq_chip")).toBeUndefined();
    expect(cols.find((c) => c.id === "eq_observacao")!.label).toBe("Observação do equipamento");
    expect(cols.length).toBe(DEFS_EQUIPAMENTO.length - 2);
  });

  test("parâmetros em texto JSON e datas", () => {
    expect(parametrosDe({ Parametros: '{"Estoque":"CLIENTE"}' }).Estoque).toBe("CLIENTE");
    expect(parametrosDe({ Parametros: "x" })).toEqual({});
    expect(dataGsystem("Extraviado")).toBe("Extraviado");
  });
});
