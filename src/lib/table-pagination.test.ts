import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { paginar, tamanhoValido } from "./table-pagination";

const rows = Array.from({ length: 130 }, (_, i) => i + 1);

describe("paginação das tabelas", () => {
  it("mostra 50 por página por padrão e conta as páginas", () => {
    const p = paginar(rows, "50", 0);
    assert.equal(p.linhas.length, 50);
    assert.equal(p.totalPaginas, 3);
    assert.deepEqual([p.inicio, p.fim, p.total], [1, 50, 130]);
  });

  it("a última página tem o resto", () => {
    const p = paginar(rows, "50", 2);
    assert.deepEqual(p.linhas, rows.slice(100));
    assert.deepEqual([p.inicio, p.fim], [101, 130]);
  });

  it("página além do fim volta para a última (ex.: depois de filtrar)", () => {
    const p = paginar(rows.slice(0, 20), "50", 5);
    assert.equal(p.pagina, 0);
    assert.equal(p.linhas.length, 20);
  });

  it("'todos' mostra tudo numa página só", () => {
    const p = paginar(rows, "todos", 3);
    assert.equal(p.linhas.length, 130);
    assert.deepEqual([p.pagina, p.totalPaginas, p.inicio, p.fim], [0, 1, 1, 130]);
  });

  it("100 por página", () => {
    assert.equal(paginar(rows, "100", 1).linhas.length, 30);
  });

  it("sem linhas mostra 0 de 0", () => {
    const p = paginar([], "50", 0);
    assert.deepEqual([p.inicio, p.fim, p.total, p.totalPaginas], [0, 0, 0, 1]);
  });

  it("tamanho salvo inválido volta ao padrão", () => {
    assert.equal(tamanhoValido("30"), "50");
    assert.equal(tamanhoValido(null, "100"), "100");
    assert.equal(tamanhoValido("todos"), "todos");
  });
});
