import { test } from "node:test";
import assert from "node:assert/strict";
import { META_TMA_MIN, duracaoMin, resumoTma } from "./painel-tma.ts";

test("meta do TMA é 15 minutos", () => {
  assert.equal(META_TMA_MIN, 15);
});

test("duração descarta negativos e mais de 24 h", () => {
  assert.equal(duracaoMin({ created_at: "2026-12-04T12:00:00Z", closed_at: "2026-12-04T12:10:00Z" }), 10);
  assert.equal(duracaoMin({ created_at: "2026-12-04T12:10:00Z", closed_at: "2026-12-04T12:00:00Z" }), null);
  assert.equal(duracaoMin({ created_at: "2026-12-02T12:00:00Z", closed_at: "2026-12-04T12:00:00Z" }), null);
});

test("resumo do dia: média, % na meta e uma barra por hora de Brasília até agora", () => {
  // 12:xx UTC = 09:xx em Brasília; 14:xx UTC = 11:xx
  const r = resumoTma(
    [
      { created_at: "2026-12-04T12:00:00Z", closed_at: "2026-12-04T12:10:00Z" }, // 10 min às 9h
      { created_at: "2026-12-04T12:00:00Z", closed_at: "2026-12-04T12:20:00Z" }, // 20 min às 9h
      { created_at: "2026-12-04T13:30:00Z", closed_at: "2026-12-04T14:00:00Z" }, // 30 min às 11h
    ],
    new Date("2026-12-04T15:30:00Z"), // 12h30 em Brasília
  );
  assert.equal(r.qtd, 3);
  assert.equal(r.media, 20);
  assert.equal(r.dentroDaMeta, 1);
  assert.equal(r.pctNaMeta, 33);
  assert.deepEqual(r.barras.map((b) => b.rotulo), ["07h", "08h", "09h", "10h", "11h", "12h"]);
  assert.equal(r.barras.find((b) => b.hora === 9)?.media, 15);
  assert.equal(r.barras.find((b) => b.hora === 10)?.media, null);
});

test("sem atendimentos: zeros e barras vazias até agora", () => {
  const r = resumoTma([], new Date("2026-12-04T11:00:00Z")); // 8h em Brasília
  assert.equal(r.qtd, 0);
  assert.equal(r.pctNaMeta, 0);
  assert.deepEqual(r.barras.map((b) => b.rotulo), ["07h", "08h"]);
});
