import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { CRITERIOS_PADRAO, entraNaAmostra, lerResultadoAuditoria, montarTranscricao, notaPonderada, temConteudoParaAuditar } from "./auditoria-qualidade";

const msg = (from_me: boolean, text: string, extra: any = {}) => ({ from_me, text, created_at: "2026-12-03T13:00:00Z", ...extra });

describe("auditoria de qualidade", () => {
  it("transcrição tira notas internas e marca robô", () => {
    const t = montarTranscricao([msg(false, "Oi"), msg(true, "Bom dia!", { is_bot_message: true }), msg(true, "nota", { is_whisper: true }), msg(true, "Olá, João")]);
    assert.match(t, /Cliente: Oi/);
    assert.match(t, /Robô: Bom dia!/);
    assert.doesNotMatch(t, /nota/);
    assert.match(t, /Operador: Olá, João/);
  });
  it("só audita conversa com operador humano e cliente", () => {
    assert.equal(temConteudoParaAuditar([msg(false, "Oi"), msg(true, "auto", { is_bot_message: true })]), false);
    assert.equal(temConteudoParaAuditar([msg(false, "Oi"), msg(true, "Olá")]), true);
  });
  it("nota ponderada ignora critério sem nota", () => {
    const n = notaPonderada({ cordialidade: 10, clareza: 8, resolucao: 5, procedimento: null, portugues: null, empatia: null }, CRITERIOS_PADRAO);
    assert.equal(n, 7); // (10 + 8 + 5*2) / 4
  });
  it("lê a resposta da IA com texto em volta e limita valores", () => {
    const r = lerResultadoAuditoria('Segue: {"notas":{"cordialidade":12,"clareza":"7,5","resolucao":null},"resumo":"ok","pontos":[{"trecho":"a","comentario":"b","positivo":true}]}', CRITERIOS_PADRAO)!;
    assert.equal(r.notas.cordialidade, 10);
    assert.equal(r.notas.clareza, 7.5);
    assert.equal(r.notas.resolucao, null);
    assert.equal(r.pontos.length, 1);
    assert.equal(lerResultadoAuditoria("sem json", CRITERIOS_PADRAO), null);
  });
  it("amostra é estável", () => {
    assert.equal(entraNaAmostra("abc", 100), true);
    assert.equal(entraNaAmostra("abc", 0), false);
    assert.equal(entraNaAmostra("abc", 37), entraNaAmostra("abc", 37));
    const dentro = Array.from({ length: 1000 }, (_, i) => entraNaAmostra(`id-${i}`, 20)).filter(Boolean).length;
    assert.ok(dentro > 120 && dentro < 280);
  });
});
