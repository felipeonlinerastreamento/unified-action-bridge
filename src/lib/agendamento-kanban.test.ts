import { describe, expect, test } from "bun:test";
import { agruparPorColuna, moverColuna } from "./agendamento-kanban";

const cols = [
  { id: "b", nome: "Agendado", cor: "emerald", ordem: 2 },
  { id: "a", nome: "Novas", cor: "slate", ordem: 1 },
];

describe("kanban do agendamento", () => {
  test("sem coluna vai para a primeira", () => {
    const g = agruparPorColuna(cols, [{ kanbanColunaId: null }, { kanbanColunaId: "b" }, { kanbanColunaId: "x" }]);
    expect(g.a.length).toBe(2);
    expect(g.b.length).toBe(1);
  });
  test("mover coluna", () => {
    const m = moverColuna(cols, "b", -1);
    expect(m.map((c) => c.id)).toEqual(["b", "a"]);
    expect(m[0].ordem).toBe(1);
    expect(moverColuna(cols, "a", -1).map((c) => c.id)).toEqual(["a", "b"]);
  });
});
