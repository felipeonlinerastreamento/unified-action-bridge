import { describe, expect, test } from "bun:test";
import { contatoSalvo, ehGrupo, nomeComReferencia, nomeSugerido } from "./contato-referencia";

describe("contato de outra empresa", () => {
  test("salvo só com referência; grupo não pede", () => {
    expect(contatoSalvo({ phone: "5531994730315", contato_referencia: null })).toBe(false);
    expect(contatoSalvo({ phone: "5531994730315", contato_referencia: "Técnico BH" })).toBe(true);
    expect(contatoSalvo({ phone: "120363182808432127-", contato_referencia: null })).toBe(true);
    expect(ehGrupo("5531994730315")).toBe(false);
  });
  test("nome com referência", () => {
    expect(nomeComReferencia(" Caique  Junio ", "Técnico Betim")).toBe("Caique Junio | Técnico Betim");
    expect(nomeComReferencia("Leandro | VMI", "VMI Sistemas")).toBe("Leandro | VMI Sistemas");
  });
  test("nome sugerido", () => {
    expect(nomeSugerido("Leandro | VMI", "5531991098723")).toBe("Leandro");
    expect(nomeSugerido("5531991098723", "5531991098723")).toBe("");
    expect(nomeSugerido(null, "553199")).toBe("");
  });
});
