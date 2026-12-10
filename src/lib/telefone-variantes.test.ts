import { describe, expect, test } from "bun:test";
import { variantesTelefone } from "./telefone-variantes";

describe("variantesTelefone", () => {
  test("com 55, sem 55, com e sem o 9º dígito", () => {
    const v = variantesTelefone("+55 (31) 99876-5432");
    for (const x of ["5531998765432", "31998765432", "3198765432", "553198765432"]) expect(v).toContain(x);
  });
  test("número antigo sem o 9 também acha a forma com 9", () => {
    expect(variantesTelefone("3188776655")).toContain("5531988776655");
  });
  test("vazio não gera nada", () => expect(variantesTelefone("", null)).toEqual([]));
});
