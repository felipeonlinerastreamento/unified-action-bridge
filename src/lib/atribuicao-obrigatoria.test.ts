import { test } from "node:test";
import assert from "node:assert/strict";
import { setorQuePrecisaAtendente } from "./atribuicao-obrigatoria";

const c = (o: any) => ({ id: "1", status: "aguardando", assigned_to: null, sector_name: "Atendimento", channel_id: "x", ...o });

test("conversa aberta no Atendimento sem atendente precisa de um", () => {
  assert.equal(setorQuePrecisaAtendente(c({}), null), "Atendimento");
  assert.equal(setorQuePrecisaAtendente(c({ sector_name: null, status: "bot" }), ""), "Atendimento");
  assert.equal(setorQuePrecisaAtendente(c({ sector_name: "atendimento" }), "Atendimento"), "Atendimento");
});
test("não mexe em quem já tem atendente, fechada ou transferida", () => {
  assert.equal(setorQuePrecisaAtendente(c({ assigned_to: "u" }), null), null);
  assert.equal(setorQuePrecisaAtendente(c({ status: "finalizado" }), null), null);
  assert.equal(setorQuePrecisaAtendente(c({ status: "aguardando_retorno" }), null), null);
  assert.equal(setorQuePrecisaAtendente(c({ sector_name: "Agendamento" }), null), null);
});
test("canal com setor de entrada próprio fica de fora", () => {
  assert.equal(setorQuePrecisaAtendente(c({ sector_name: "Agendamento" }), "Agendamento"), null);
  assert.equal(setorQuePrecisaAtendente(c({ sector_name: null }), "Agendamento"), null);
});
