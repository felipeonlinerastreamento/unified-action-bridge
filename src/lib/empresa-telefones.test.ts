import { describe, expect, test } from "bun:test";
import { lerTodasAsPaginas, telefonesRemovidos } from "./empresa-telefones";

describe("telefonesRemovidos", () => {
  test("só sai o que a pessoa tirou da tela", () => {
    expect(telefonesRemovidos(["5531994920703", "5531997999804"], ["5531997999804"])).toEqual(["5531994920703"]);
  });
  test("número que a tela não mostrou não é apagado", () => {
    expect(telefonesRemovidos([], ["5531990000000"])).toEqual([]);
  });
  test("compara só os dígitos", () => {
    expect(telefonesRemovidos(["(31) 99492-0703"], ["5531994920703".slice(2)])).toEqual([]);
    expect(telefonesRemovidos(["31 99492-0703"], ["31994920703"])).toEqual([]);
  });
});

describe("lerTodasAsPaginas", () => {
  test("lê além das primeiras 1.000 linhas", async () => {
    const base = Array.from({ length: 2384 }, (_, i) => i);
    const lidas = await lerTodasAsPaginas<number>(async (de, ate) => ({ data: base.slice(de, ate + 1), error: null }));
    expect(lidas.length).toBe(2384);
  });
  test("erro do banco aparece", async () => {
    await expect(lerTodasAsPaginas(async () => ({ data: null, error: { message: "falhou" } }))).rejects.toThrow("falhou");
  });
});
