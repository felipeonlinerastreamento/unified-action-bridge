import { describe, expect, test } from "bun:test";
import { cliqueEmControle, deEntradas, deSituacao, deVinculos, filtroVinculos, juntarMovimentacoes, variantesPlaca } from "./estoque-movimentacoes";

describe("estoque-movimentacoes", () => {
  test("filtro com código, série, chip, placa e acessório", () => {
    const f = filtroVinculos({ titulo: "x", codigo: 123, serie: 'AB"1', chip: ["8955", "8955", null, "3199"], placa: "abc1d23", acessorioNome: "Relé" });
    expect(f).toBe('equipamento_codigo.eq.123,equipamento_serie.eq."AB1",chip.eq."8955",chip.eq."3199",placa.eq."ABC1D23",placa.eq."ABC-1D23",acessorios->>nome.eq."Relé"');
  });
  test("sem nada para procurar devolve null; código não numérico é ignorado", () => {
    expect(filtroVinculos({ titulo: "x" })).toBeNull();
    expect(filtroVinculos({ titulo: "x", codigo: "abc" })).toBeNull();
  });
  test("placa", () => {
    expect(variantesPlaca("ABC-1234")).toEqual(["ABC1234", "ABC-1234"]);
    expect(variantesPlaca("")).toEqual([]);
  });
  test("junta, tira repetidos e ordena do mais recente", () => {
    const v = deVinculos([
      { id: 1, created_at: "2026-12-01T10:00:00Z", operacao: "vincular", equipamento_codigo: 9, placa: "ABC1234", sucesso: true },
      { id: 2, created_at: "2026-12-03T10:00:00Z", operacao: "kit_adicionar", acessorios: { nome: "Relé", de: 0, para: 1 }, sucesso: false, erro: "x" },
    ]);
    const s = deSituacao([{ id: 3, created_at: "2026-12-02T10:00:00Z", de: null, para: "disponivel" }]);
    const e = deEntradas([{ id: 4, criado_em: "2026-12-04T10:00:00Z", quantidade: 5, saldo_antes: 1, saldo_depois: 6, nota_fiscal: "77" }]);
    const t = juntarMovimentacoes([v, s, e, v]);
    expect(t.map((m) => m.id)).toEqual(["e:4", "v:2", "s:3", "v:1"]);
    expect(t[1].falhou).toBe(true);
    expect(t[1].detalhe).toContain("Relé: 0 → 1");
    expect(t[0].detalhe).toContain("NF 77");
    expect(juntarMovimentacoes([v, s, e], 2)).toHaveLength(2);
  });
  test("clique em controle", () => {
    expect(cliqueEmControle({ closest: () => ({}) } as any)).toBe(true);
    expect(cliqueEmControle({ closest: () => null } as any)).toBe(false);
    expect(cliqueEmControle(null)).toBe(false);
    expect(cliqueEmControle({ closest: () => null } as any, { contains: () => false })).toBe(true);
  });
});
