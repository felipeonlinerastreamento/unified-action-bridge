import { test } from "node:test";
import assert from "node:assert/strict";
import { destinosPermitidos, patchSituacao, dataDaAssinatura } from "./contratos-situacao";

const hoje = "2026-12-22";

test("destinos por situação", () => {
  assert.deepEqual(destinosPermitidos({ status: "rascunho" }), []);
  assert.deepEqual(destinosPermitidos({ status: "cancelado" }), []);
  assert.deepEqual(destinosPermitidos({ status: "enviado", enviado_em: "x", token: "t" }), ["assinado", "nao_assinado", "cancelado"]);
  // GSystem não tem link: não volta para aguardando
  assert.deepEqual(destinosPermitidos({ status: "nao_assinado", provedor: "gsystem", enviado_em: "x" }), ["assinado", "cancelado"]);
  assert.deepEqual(destinosPermitidos({ status: "assinado", provedor: "proprio", enviado_em: "x", token: "t" }), ["enviado", "nao_assinado", "cancelado"]);
  assert.deepEqual(destinosPermitidos({ status: "aceito_tacito" }), ["assinado", "cancelado"]);
});

test("marcar como assinado segue o fluxo de assinado", () => {
  const p = patchSituacao({ status: "enviado", enviado_em: "x", token: "t" }, "assinado", { data: "2026-12-10", hoje });
  assert.equal(p.status, "assinado");
  assert.equal(p.assinatura_canal, "manual");
  assert.equal(p.assinado_em, "2026-12-10T15:00:00.000Z");
  assert.equal(p.vigencia_inicio, "2026-12-10");
  // já tem vigência: mantém; termo não ganha vigência
  assert.equal(patchSituacao({ status: "enviado", vigencia_inicio: "2026-01-01" }, "assinado", { hoje }).vigencia_inicio, undefined);
  assert.equal(patchSituacao({ status: "enviado", tipo_documento: "termo" }, "assinado", { hoje }).vigencia_inicio, undefined);
  assert.throws(() => patchSituacao({ status: "enviado" }, "assinado", { data: "2027-01-01", hoje }), /futuro/);
});

test("data da assinatura: escolhida, anexo do GSystem ou hoje", () => {
  assert.equal(dataDaAssinatura({ status: "x" }, "2026-05-05", hoje), "2026-05-05");
  assert.equal(dataDaAssinatura({ status: "x", dados: { anexado_em: "2025-03-04T10:00:00Z" } }, null, hoje), "2025-03-04");
  assert.equal(dataDaAssinatura({ status: "x" }, "", hoje), hoje);
});

test("cancelar exige motivo; voltar limpa a assinatura", () => {
  assert.throws(() => patchSituacao({ status: "enviado" }, "cancelado", { hoje }), /motivo/);
  assert.equal(patchSituacao({ status: "enviado" }, "cancelado", { motivo: "cliente desistiu", hoje }).cancelado_motivo, "cliente desistiu");
  const v = patchSituacao({ status: "assinado", enviado_em: "x", token: "t" }, "enviado", { hoje });
  assert.deepEqual(v, { status: "enviado", assinado_em: null, assinatura_canal: null, assinatura_nome: null });
  assert.throws(() => patchSituacao({ status: "rascunho" }, "assinado", { hoje }), /Rascunho/);
});
