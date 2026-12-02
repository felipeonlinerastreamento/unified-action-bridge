import { test } from "node:test";
import assert from "node:assert/strict";
import { diasNaEtapa, ehOnline360, foraDoPrazo } from "./crm-projetos.ts";

const agora = new Date("2026-12-01T12:00:00Z");
test("dias na etapa", () => {
  assert.equal(diasNaEtapa("2026-11-01T12:00:00Z", agora), 30);
  assert.equal(diasNaEtapa("2026-12-02T12:00:00Z", agora), 0);
  assert.equal(diasNaEtapa(null, agora), 0);
});
test("fora do prazo só com prazo definido", () => {
  assert.equal(foraDoPrazo("2026-10-30T12:00:00Z", 30, agora), true);
  assert.equal(foraDoPrazo("2026-11-01T12:00:00Z", 30, agora), false);
  assert.equal(foraDoPrazo("2026-01-01T12:00:00Z", 0, agora), false);
});
test("produto Online 360", () => {
  assert.equal(ehOnline360("Online 360"), true);
  assert.equal(ehOnline360(null, "Implantação ONLINE360 frota"), true);
  assert.equal(ehOnline360("Rastreamento"), false);
});

import { filtrarProjetos, proximaEtapa } from "./crm-projetos.ts";
test("próxima etapa", () => {
  const e = [{ id: "b", position: 2 }, { id: "a", position: 1 }, { id: "c", position: 3 }];
  assert.equal(proximaEtapa(e, "a")?.id, "b");
  assert.equal(proximaEtapa(e, "c"), null);
  assert.equal(proximaEtapa(e, null)?.id, "a");
});
test("filtros de projetos", () => {
  const base = { busca: "", ownerId: "", categoryId: "", campoData: "created_at" as const, de: "", ate: "", mostrarConcluidos: false };
  const l = [
    { title: "A", status: "ativo", owner_id: "u1", category_id: "p1", created_at: "2026-11-30T23:30:00-03:00" },
    { title: "B", status: "ativo", owner_id: null, category_id: "p2", created_at: "2026-12-01T10:00:00-03:00" },
    { title: "C", status: "concluido", owner_id: "u1", category_id: "p1", created_at: "2026-12-01T10:00:00-03:00" },
  ];
  assert.deepEqual(filtrarProjetos(l, base).map((x) => x.title), ["A", "B"]);
  assert.deepEqual(filtrarProjetos(l, { ...base, ownerId: "none" }).map((x) => x.title), ["B"]);
  assert.deepEqual(filtrarProjetos(l, { ...base, ownerId: "u1", mostrarConcluidos: true }).map((x) => x.title), ["A", "C"]);
  assert.deepEqual(filtrarProjetos(l, { ...base, de: "2026-12-01" }).map((x) => x.title), ["B"]);
  assert.deepEqual(filtrarProjetos(l, { ...base, ate: "2026-11-30" }).map((x) => x.title), ["A"]);
});

import { envolvidos, proximoLembrete } from "./crm-projetos.ts";
test("lembretes recorrentes", () => {
  const ini = new Date("2026-12-01T12:00:00Z");
  const agora = new Date("2026-12-03T13:00:00Z");
  assert.equal(proximoLembrete(ini, "diaria", agora)?.toISOString(), "2026-12-04T12:00:00.000Z");
  assert.equal(proximoLembrete(ini, "semanal", agora)?.toISOString(), "2026-12-08T12:00:00.000Z");
  assert.equal(proximoLembrete(ini, "mensal", agora)?.toISOString(), "2027-01-01T12:00:00.000Z");
  assert.equal(proximoLembrete(ini, "unica", agora), null);
});
test("envolvidos sem repetir", () => {
  assert.deepEqual(envolvidos({ owner_id: "a", responsaveis: ["b", "a"] }), ["a", "b"]);
  assert.deepEqual(envolvidos({ owner_id: null, responsaveis: [] }), []);
});
test("filtro de responsável inclui os corresponsáveis", () => {
  const base = { busca: "", ownerId: "u2", categoryId: "", campoData: "created_at" as const, de: "", ate: "", mostrarConcluidos: false };
  const l = [{ title: "A", status: "ativo", owner_id: "u1", responsaveis: ["u2"], termometro: "quente" }, { title: "B", status: "ativo", owner_id: "u1", termometro: "frio" }];
  assert.deepEqual(filtrarProjetos(l, base).map((x) => x.title), ["A"]);
  assert.deepEqual(filtrarProjetos(l, { ...base, ownerId: "", termometro: "frio" }).map((x) => x.title), ["B"]);
});
