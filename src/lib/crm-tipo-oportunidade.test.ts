import { describe, expect, test } from "bun:test";
import { codigoTipoOportunidade, rotuloTipoOportunidade } from "./crm-tipo-oportunidade";

describe("tipo da oportunidade", () => {
  test("nomes padrão viram código", () => {
    expect(codigoTipoOportunidade("Upsell")).toBe("upsell");
    expect(codigoTipoOportunidade("Nova venda")).toBe("new");
    expect(codigoTipoOportunidade("Renovação")).toBe("renewal");
    expect(codigoTipoOportunidade("recuperacao")).toBe("recovery");
  });
  test("código continua código", () => {
    expect(codigoTipoOportunidade("renewal")).toBe("renewal");
  });
  test("tipo criado pelo usuário é gravado pelo nome", () => {
    expect(codigoTipoOportunidade("Indicação parceiro")).toBe("Indicação parceiro");
  });
  test("vazio vira nova venda", () => {
    expect(codigoTipoOportunidade("")).toBe("new");
    expect(rotuloTipoOportunidade(null)).toBe("Nova venda");
  });
  test("código vira nome na tela", () => {
    expect(rotuloTipoOportunidade("upsell")).toBe("Upsell");
    expect(rotuloTipoOportunidade("Indicação parceiro")).toBe("Indicação parceiro");
  });
});
