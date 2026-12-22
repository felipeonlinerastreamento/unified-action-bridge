import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  applyColumnFilters, buildExportSheet, distinctOptions, EMPTY_LABEL, isFilterActive, numeroDigitado, resolveVisibleIds, type TableColumn,
} from "./table-columns";

type R = { id: number; modelo: string | null; status: string; placa?: string };
const rows: R[] = [
  { id: 1, modelo: "ST310", status: "Disponível" },
  { id: 2, modelo: "ST310", status: "Vinculado", placa: "ABC1D23" },
  { id: 3, modelo: "GT06", status: "Disponível" },
  { id: 4, modelo: null, status: "Inativo" },
];
const cols: TableColumn<R>[] = [
  { id: "id", label: "ID", value: (r) => r.id },
  { id: "modelo", label: "Modelo", value: (r) => r.modelo },
  { id: "status", label: "Status", value: (r) => r.status },
  { id: "placa", label: "Placa", value: (r) => r.placa, defaultHidden: true },
  { id: "acoes", label: "Ações", value: () => "", data: false },
];

describe("table column filters", () => {
  it("filtra por texto ignorando acentos e maiúsculas", () => {
    assert.deepEqual(applyColumnFilters(rows, cols, { status: { text: "disponivel" } }).map((r) => r.id), [1, 3]);
  });

  it("combina filtros de colunas diferentes (E)", () => {
    const out = applyColumnFilters(rows, cols, { modelo: { values: ["ST310"] }, status: { values: ["Disponível"] } });
    assert.deepEqual(out.map((r) => r.id), [1]);
  });

  it("permite filtrar células vazias", () => {
    assert.deepEqual(applyColumnFilters(rows, cols, { modelo: { values: [EMPTY_LABEL] } }).map((r) => r.id), [4]);
  });

  it("lista de valores considera só os filtros das outras colunas", () => {
    const opts = distinctOptions(rows, cols, { status: { values: ["Disponível"] }, modelo: { values: ["GT06"] } }, "modelo");
    assert.deepEqual(opts, [{ value: "GT06", count: 1 }, { value: "ST310", count: 1 }]);
  });
});

describe("column visibility and export", () => {
  it("colunas ocultas por padrão começam escondidas e ids inválidos são ignorados", () => {
    assert.deepEqual(resolveVisibleIds(cols, undefined), ["id", "modelo", "status", "acoes"]);
    assert.deepEqual(resolveVisibleIds(cols, ["placa", "xyz"]), ["placa"]);
    assert.deepEqual(resolveVisibleIds(cols, ["acoes"]), ["id", "modelo", "status", "acoes"]);
  });

  it("exporta apenas colunas visíveis de dados, na ordem da tabela", () => {
    const sheet = buildExportSheet(rows.slice(0, 2), cols, ["status", "id", "acoes"]);
    assert.deepEqual(sheet.headers, ["ID", "Status"]);
    assert.deepEqual(sheet.rows, [[1, "Disponível"], [2, "Vinculado"]]);
  });
});

import { expect, test } from "bun:test";
import { contemTexto as _contem, matchesFilter as _mf } from "./table-columns";
test("filtro de texto ignora hífen e espaço (placa)", () => {
  expect(_contem("ABC-1D23", "abc1d23")).toBe(true);
  expect(_contem("ABC1D23", "ABC-1D")).toBe(true);
  expect(_contem("ABC 1234", "c12")).toBe(true);
  expect(_contem("ABC1D23", "XYZ")).toBe(false);
  expect(_mf("HGA-0102", { text: "hga0102" })).toBe(true);
});

describe("faixa de/até em colunas de número e data", () => {
  type R = { n: number | null; d: string | null };
  const cols: TableColumn<R>[] = [
    { id: "n", label: "Veículos", value: (r) => r.n, kind: "number" },
    { id: "d", label: "Último contato", value: (r) => r.d, kind: "date" },
  ];
  const rows: R[] = [{ n: 0, d: null }, { n: 5, d: "2026-11-30" }, { n: 12, d: "2026-12-10" }, { n: null, d: "2026-12-15T10:00:00Z" }];

  it("filtra números por faixa inclusiva e deixa vazio de fora", () => {
    assert.deepEqual(applyColumnFilters(rows, cols, { n: { de: "5", ate: "12" } }).map((r) => r.n), [5, 12]);
    assert.deepEqual(applyColumnFilters(rows, cols, { n: { de: "1" } }).map((r) => r.n), [5, 12]);
    assert.deepEqual(applyColumnFilters(rows, cols, { n: { ate: "0" } }).map((r) => r.n), [0]);
  });

  it("aceita número no padrão brasileiro", () => {
    assert.equal(numeroDigitado("1.234,5"), 1234.5);
    assert.equal(numeroDigitado("1234.5"), 1234.5);
    assert.equal(numeroDigitado("abc"), null);
    assert.equal(numeroDigitado(" "), null);
  });

  it("filtra datas ISO pela faixa, inclusive timestamp", () => {
    assert.deepEqual(applyColumnFilters(rows, cols, { d: { de: "2026-12-01" } }).map((r) => r.n), [12, null]);
    assert.deepEqual(applyColumnFilters(rows, cols, { d: { ate: "2026-12-10" } }).map((r) => r.n), [5, 12]);
  });

  it("faixa conta como filtro ativo e combina com a lista marcada", () => {
    assert.equal(isFilterActive({ de: "1" }), true);
    assert.equal(isFilterActive({ de: " ", ate: "" }), false);
    assert.deepEqual(applyColumnFilters(rows, cols, { n: { de: "1", values: ["12"] } }).map((r) => r.n), [12]);
  });

  it("coluna sem kind ignora de/até", () => {
    const texto: TableColumn<R>[] = [{ id: "n", label: "N", value: (r) => r.n }];
    assert.equal(applyColumnFilters(rows, texto, { n: { de: "5" } }).length, 4);
  });
});

import { valoresAoAplicar as _vaa } from "./table-columns";
{ // busca na lista de valores (como no Excel)
  const ops = [{ value: "ABC-1D23" }, { value: "QXZ6E77" }, { value: "XYZ9876" }, { value: "(vazio)" }];
  test("sem busca e tudo marcado não filtra", () => {
    expect(_vaa(ops, new Set(ops.map((o) => o.value)), "")).toEqual({});
  });
  test("sem busca vale o que está marcado", () => {
    expect(_vaa(ops, new Set(["QXZ6E77"]), "")).toEqual({ values: ["QXZ6E77"] });
  });
  test("busca digitada fica só com os valores que batem", () => {
    expect(_vaa(ops, new Set(ops.map((o) => o.value)), "qxz6e77")).toEqual({ values: ["QXZ6E77"] });
    expect(_vaa(ops, new Set(ops.map((o) => o.value)), "abc1d")).toEqual({ values: ["ABC-1D23"] });
  });
  test("busca sem valor parecido vira 'contém'", () => {
    expect(_vaa(ops, new Set(ops.map((o) => o.value)), "ZZZ0000")).toEqual({ texto: "ZZZ0000" });
  });
}
