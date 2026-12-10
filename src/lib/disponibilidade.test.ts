import { describe, expect, test } from "bun:test";
import { bloqueioLiberacao, chaveSerie, diasDesde, podeMudar, resumoPorModelo } from "./disponibilidade";

describe("disponibilidade física", () => {
  test("o que volta do campo passa pela manutenção", () => {
    expect(podeMudar("entregue_base", "disponivel")).toBe(false);
    expect(podeMudar("entregue_base", "em_manutencao")).toBe(true);
    expect(podeMudar("em_manutencao", "disponivel")).toBe(true);
    expect(podeMudar("disponivel", "reservado")).toBe(true);
  });
  test("chip obrigatório", () => {
    expect(bloqueioLiberacao("8955051111111111111")).toBeNull();
    expect(bloqueioLiberacao("")).not.toBeNull();
  });
  test("série comparável", () => {
    expect(chaveSerie("00120023")).toBe("120023");
    expect(chaveSerie("abc-123")).toBe("ABC123");
  });
  test("dias e resumo", () => {
    expect(diasDesde("2026-12-01T00:00:00Z", new Date("2026-12-07T12:00:00Z"))).toBe(6);
    const r = resumoPorModelo([
      { modelo: "JC400", situacao: "disponivel" }, { modelo: "JC400", situacao: "reservado" },
      { modelo: null, situacao: "disponivel" }, { modelo: "X", situacao: "instalado" },
    ]);
    expect(r[0]).toMatchObject({ modelo: "JC400", disponivel: 1, reservado: 1 });
    expect(r.length).toBe(2);
  });
});

import { liberadosPorOperador, limitesDiaSP, somarDias } from "./disponibilidade";
describe("liberados do dia", () => {
  test("dia de SP em UTC e navegação", () => {
    expect(limitesDiaSP("2026-12-09")).toEqual({ de: "2026-12-09T03:00:00.000Z", ate: "2026-12-10T03:00:00.000Z" });
    expect(somarDias("2026-12-01", -1)).toBe("2026-11-30");
  });
  test("agrupa por operador, mais liberações primeiro, por horário", () => {
    const g = liberadosPorOperador([
      { serie: "2", created_at: "2026-12-09T15:00:00Z", user_nome: "Ana" },
      { serie: "1", created_at: "2026-12-09T13:00:00Z", user_nome: "Ana" },
      { serie: "3", created_at: "2026-12-09T14:00:00Z", user_nome: "Bruno" },
    ]);
    expect(g.map((x) => x.operador)).toEqual(["Ana", "Bruno"]);
    expect(g[0].itens.map((i) => i.serie)).toEqual(["1", "2"]);
  });
});

import { tecnicoNoEstoque } from "./disponibilidade";

describe("técnico no estoque", () => {
  test("equipamento devolvido na base não aparece com o técnico do GSystem", () => {
    expect(tecnicoNoEstoque("Kauã", "entregue_base")).toBeNull();
    expect(tecnicoNoEstoque("Kauã", "disponivel")).toBeNull();
    expect(tecnicoNoEstoque("Kauã", "com_tecnico")).toBe("Kauã");
    expect(tecnicoNoEstoque("Kauã", null)).toBe("Kauã");
    expect(tecnicoNoEstoque(null, "com_tecnico")).toBeNull();
  });
});
