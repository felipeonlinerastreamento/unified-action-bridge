import { describe, expect, test } from "bun:test";
import { mencoesDoTexto, rotuloDoContato, trocarMencoes } from "./mencoes";

describe("menções do WhatsApp", () => {
  test("acha códigos e telefones marcados", () => {
    expect(mencoesDoTexto("@256105158574264 e @37791635349664 vejam @256105158574264")).toEqual(["256105158574264", "37791635349664"]);
    expect(mencoesDoTexto("mande para suporte@onlinerastreamento.com.br")).toEqual([]);
    expect(mencoesDoTexto("@5531999209739 ok")).toEqual(["5531999209739"]);
  });
  test("rótulo: nome ou telefone formatado", () => {
    expect(rotuloDoContato("Kamilly", "5531994440892")).toBe("Kamilly");
    expect(rotuloDoContato(null, "5531994440892")).toBe("(31) 99444-0892");
    expect(rotuloDoContato("", "553136232190")).toBe("(31) 3623-2190");
  });
  test("troca o código pelo nome e mantém o que não conhece", () => {
    const nomes = new Map([["256105158574264", "Central Online Rastreamento"], ["5531999209739", "Daryanne"]]);
    expect(trocarMencoes("@256105158574264 bom dia, @111111111111111 e @31999209739", nomes))
      .toBe("@Central Online Rastreamento bom dia, @111111111111111 e @Daryanne");
  });
});
