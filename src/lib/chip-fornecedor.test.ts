import { describe, expect, test } from "bun:test";
import { faixasEncontradas, fornecedorDoChip, iccidDe } from "./chip-fornecedor";

describe("fornecedor do chip", () => {
  test("ICCID do texto do GSystem", () => {
    expect(iccidDe("89550537100002356408 - (11) 99206-8333")).toBe("89550537100002356408");
    expect(iccidDe("(11) 99206-8333")).toBe("");
  });
  test("prefixo mais longo vence", () => {
    const mapa = { "895505": "Claro", "89550537": "Fornecedor X" };
    expect(fornecedorDoChip("89550537100002356408 - (11) 9", mapa)).toBe("Fornecedor X");
    expect(fornecedorDoChip("8955051111111111111", mapa)).toBe("Claro");
    expect(fornecedorDoChip("8955681111111111111", mapa)).toBe("");
  });
  test("faixas encontradas", () => {
    expect(faixasEncontradas(["8955051111111111111", "8955052222222222222", "8955683333333333333", null])).toEqual([
      { prefixo: "895505", qtd: 2 },
      { prefixo: "895568", qtd: 1 },
    ]);
  });
});

import { separarChip } from "./chip-fornecedor";
describe("separarChip", () => {
  test("ICCID e número no mesmo texto", () => {
    expect(separarChip("89550534000123456789 - (11) 98765-4321")).toEqual({ iccid: "89550534000123456789", numero: "(11) 98765-4321" });
  });
  test("só ICCID", () => expect(separarChip("8955053400012345678")).toEqual({ iccid: "8955053400012345678", numero: "" }));
  test("só número", () => expect(separarChip("(31) 99999-0000")).toEqual({ iccid: "", numero: "(31) 99999-0000" }));
  test("vazio", () => expect(separarChip(null)).toEqual({ iccid: "", numero: "" }));
});
