import { test } from "node:test";
import assert from "node:assert/strict";
import { clienteDosSignatarios, signatariosDoDocumento, situacaoDosSignatarios } from "./contratos-signatarios.ts";

// Contrato nº 10: Felipe aparece 3 vezes (empresa), Rosimeire e Luciano são do cliente.
const sigs = [
  { public_id: "1", name: "Felipe Ponciano Damasceno", email: "comercial@onlinerastreamento.com.br", action: { name: "SIGN" }, signed: { created_at: "2024-09-10T14:20:00Z" } },
  { public_id: "2", name: "Rosimeire Viana Pombal", email: "rosi@cliente.com", action: { name: "SIGN" }, signed: { created_at: "2024-09-20T10:00:00Z" } },
  { public_id: "3", name: "Luciano Simon Batista", email: "luciano@cliente.com", action: { name: "SIGN" }, viewed: { created_at: "2024-09-11T10:00:00Z" } },
  { public_id: "4", name: "Felipe Ponciano Damasceno", email: null, action: { name: "SIGN" }, signed: { created_at: "2024-09-23T21:23:00Z" } },
];

test("papéis: empresa pelo domínio/nome, cliente os demais", () => {
  const l = signatariosDoDocumento(sigs, "conta@x.com");
  assert.deepEqual(l.map((s) => s.papel), ["contratada", "contratante", "contratante", "contratada"]);
  assert.equal(clienteDosSignatarios(l), "Rosimeire Viana Pombal, Luciano Simon Batista");
});

test("situação: falta alguém = enviado; todos assinaram = assinado; recusa = cancelado", () => {
  const l = signatariosDoDocumento(sigs, "conta@x.com");
  const s = situacaoDosSignatarios(l);
  assert.equal(s.status, "enviado");
  assert.deepEqual(s.pendentes.map((p) => p.nome), ["Luciano Simon Batista"]);
  const todos = signatariosDoDocumento(sigs.map((x) => ({ ...x, signed: x.signed ?? { created_at: "2024-09-25T10:00:00Z" } })), "conta@x.com");
  const t = situacaoDosSignatarios(todos);
  assert.equal(t.status, "assinado");
  assert.equal(t.assinaturaCliente?.em, "2024-09-25T10:00:00.000Z");
  const rec = signatariosDoDocumento([{ ...sigs[2], rejected: { created_at: "2024-09-12T00:00:00Z", reason: "valor" } }], "c@x.com");
  assert.equal(situacaoDosSignatarios(rec).status, "cancelado");
});
