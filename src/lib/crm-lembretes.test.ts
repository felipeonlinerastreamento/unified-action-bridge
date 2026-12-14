import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { diaSP, filtrarPeriodo, localSPParaIso, situacaoLembrete } from "./crm-lembretes";

const agora = new Date("2026-12-14T18:00:00Z"); // 15:00 em SP
const l = (iso: string, concluido = false) => ({ lembrar_em: iso, notificado_em: null, concluido_em: concluido ? "2026-12-14T10:00:00Z" : null });

describe("lembretes das oportunidades", () => {
  it("dia em São Paulo vira à meia-noite local", () => {
    assert.equal(diaSP(new Date("2026-12-15T02:30:00Z")), "2026-12-14");
    assert.equal(diaSP(new Date("2026-12-15T03:30:00Z")), "2026-12-15");
  });
  it("situação", () => {
    assert.equal(situacaoLembrete(l("2026-12-14T19:00:00Z"), agora), "hoje");
    assert.equal(situacaoLembrete(l("2026-12-14T12:00:00Z"), agora), "atrasado");
    assert.equal(situacaoLembrete(l("2026-12-10T12:00:00Z"), agora), "atrasado");
    assert.equal(situacaoLembrete(l("2026-12-20T12:00:00Z"), agora), "futuro");
    assert.equal(situacaoLembrete(l("2026-12-10T12:00:00Z", true), agora), "concluido");
  });
  it("períodos", () => {
    const lista = [l("2026-12-14T19:00:00Z"), l("2026-12-10T12:00:00Z"), l("2026-12-18T12:00:00Z"), l("2027-01-30T12:00:00Z"), l("2026-12-14T13:00:00Z", true)];
    assert.equal(filtrarPeriodo(lista, "hoje", agora).length, 1);
    assert.equal(filtrarPeriodo(lista, "atrasados", agora).length, 1);
    assert.equal(filtrarPeriodo(lista, "proximos_7_dias", agora).length, 3);
    assert.equal(filtrarPeriodo(lista, "pendentes", agora).length, 4);
    assert.equal(filtrarPeriodo(lista, "todos", agora).length, 5);
  });
  it("datetime-local em horário de São Paulo", () => {
    assert.equal(localSPParaIso("2026-12-15T09:30"), "2026-12-15T12:30:00.000Z");
    assert.equal(localSPParaIso("15/12/2026"), null);
  });
});
