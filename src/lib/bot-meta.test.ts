import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { coberturaPorAssunto, evolucaoSemanal, resumoAvaliacoes } from "./bot-meta";

const l = (d: string, outcome: string, rule_name: string | null = null) => ({ created_at: d, outcome, rule_name });

describe("evolução da meta do robô", () => {
  const logs = [
    l("2026-12-01T12:00:00Z", "simulated", "Saudação sem assunto"),
    l("2026-12-01T13:00:00Z", "simulated", "Dúvida (resposta padrão)"),
    l("2026-12-02T13:00:00Z", "unmatched"),
    l("2026-12-02T14:00:00Z", "skipped_ticket_open", "Saudação sem assunto"),
    l("2026-12-03T14:00:00Z", "sent", "Instalação / agendamento"),
  ];
  it("conta só o que o robô avaliou e separa resposta padrão e sem assunto", () => {
    const [s] = evolucaoSemanal(logs);
    assert.equal(s.semana, "2026-11-30");
    assert.deepEqual([s.avaliadas, s.resolvidas, s.padrao, s.semAssunto, s.pct], [4, 2, 1, 1, 50]);
  });
  it("cobertura por assunto", () => {
    const c = coberturaPorAssunto(logs);
    assert.equal(c.find((x) => x.assunto === "Não entendeu")?.qtd, 1);
    assert.equal(c.reduce((s, x) => s + x.qtd, 0), 4);
  });
  it("avaliações descartadas pela gestão não contam", () => {
    const r = resumoAvaliacoes([{ voto: 1, validacao: null }, { voto: -1, validacao: "descartada" }, { voto: -1, validacao: "confirmada" }]);
    assert.deepEqual(r, { positivas: 1, negativas: 1, pendentes: 1, pctPositiva: 50 });
  });
});

import { chamouOperador } from "./bot-meta";
describe("modo conversa na meta", () => {
  it("chamada ao operador conta na meta e não como resolvida", () => {
    const logs = [
      { created_at: "2026-12-01T10:00:00Z", outcome: "sent", rule_name: "Robô (conversa)" },
      { created_at: "2026-12-01T11:00:00Z", outcome: "handoff", rule_name: "Robô (conversa)" },
      { created_at: "2026-12-01T12:00:00Z", outcome: "simulated", rule_name: "Robô (conversa)", detected_intent: "Chamaria o operador: x" },
    ];
    assert.equal(chamouOperador(logs[1]), true);
    assert.equal(chamouOperador(logs[2]), true);
    const [s] = evolucaoSemanal(logs);
    assert.equal(s.avaliadas, 3);
    assert.equal(s.resolvidas, 1);
    assert.equal(s.chamouOperador, 2);
  });
});
