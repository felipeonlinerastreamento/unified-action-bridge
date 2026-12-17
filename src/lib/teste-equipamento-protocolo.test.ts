import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { notaSemProtocolo, validarProtocoloTeste } from "./teste-equipamento-protocolo";

const base = { temProtocolo: false, resultado: "" as const, semProtocolo: false, motivoSemProtocolo: "", isAdmin: false };

describe("protocolo obrigatório no teste de equipamento", () => {
  it("operador precisa do protocolo e do resultado", () => {
    assert.match(validarProtocoloTeste(base)!, /protocolo de abertura/);
    assert.match(validarProtocoloTeste({ ...base, temProtocolo: true })!, /resultado/);
    assert.equal(validarProtocoloTeste({ ...base, temProtocolo: true, resultado: "parcial" }), null);
  });
  it("operador não pode finalizar sem protocolo", () => {
    assert.match(validarProtocoloTeste({ ...base, semProtocolo: true, motivoSemProtocolo: "x" })!, /administradores/);
  });
  it("admin finaliza sem protocolo só com observação", () => {
    assert.match(validarProtocoloTeste({ ...base, isAdmin: true, semProtocolo: true, motivoSemProtocolo: "  " })!, /observação/);
    assert.equal(validarProtocoloTeste({ ...base, isAdmin: true, semProtocolo: true, motivoSemProtocolo: "cliente sem OS" }), null);
  });
  it("admin com protocolo segue a regra normal", () => {
    assert.match(validarProtocoloTeste({ ...base, isAdmin: true })!, /protocolo de abertura/);
  });
  it("nota registra o motivo e quem finalizou", () => {
    assert.equal(notaSemProtocolo(" teste avulso ", "Felipe"), "Finalizado sem protocolo de abertura (admin: Felipe). Motivo: teste avulso");
    assert.equal(notaSemProtocolo("x"), "Finalizado sem protocolo de abertura (admin). Motivo: x");
  });
});
