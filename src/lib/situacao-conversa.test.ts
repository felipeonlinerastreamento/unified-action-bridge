import { describe, expect, test } from "bun:test";
import { camposDaMarcacao, passaFiltroContato, situacaoDaConversa } from "./situacao-conversa";

describe("situação da conversa", () => {
  test("marcar e ler de volta dá a mesma situação", () => {
    for (const s of ["cliente", "interno", "fornecedor"] as const) {
      const c = camposDaMarcacao(s) as { interno: boolean; interno_motivo: string | null };
      expect(situacaoDaConversa(c.interno, c.interno_motivo)).toBe(s);
    }
  });
  test("fornecedor fica fora dos números, como o interno, e não volta sozinho", () => {
    expect(camposDaMarcacao("fornecedor")).toMatchObject({ interno: true, interno_manual: true });
  });
  test("marcações que já existem continuam valendo", () => {
    expect(situacaoDaConversa(true, "marcado pela equipe")).toBe("interno");
    expect(situacaoDaConversa(true, "grupo interno")).toBe("interno");
    expect(situacaoDaConversa(true, "técnico ou parceiro (pelo nome)")).toBe("interno");
    expect(situacaoDaConversa(true, null)).toBe("interno");
    expect(situacaoDaConversa(true, "fornecedor")).toBe("fornecedor");
    expect(situacaoDaConversa(false, null)).toBe("cliente");
    expect(situacaoDaConversa(false, "fornecedor")).toBe("cliente");
    expect(situacaoDaConversa(undefined, undefined)).toBe("cliente");
  });
  test("automático só devolve a decisão à rotina", () => {
    expect(camposDaMarcacao("auto")).toEqual({ interno_manual: null });
  });
  test("filtro da Central separa os três", () => {
    expect(passaFiltroContato("all", "fornecedor")).toBe(true);
    expect(passaFiltroContato("clientes", "fornecedor")).toBe(false);
    expect(passaFiltroContato("internos", "fornecedor")).toBe(false);
    expect(passaFiltroContato("fornecedores", "fornecedor")).toBe(true);
    expect(passaFiltroContato("internos", "interno")).toBe(true);
  });
});
