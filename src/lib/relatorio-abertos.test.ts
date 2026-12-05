import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { agruparAbertos, diasEmAberto, ehPerguntaAbertos, tabelaAbertosMarkdown } from "./relatorio-abertos";

const agora = new Date("2026-12-03T23:00:00Z");

describe("relatório de atendimentos em aberto", () => {
  it("reconhece o pedido", () => {
    assert.equal(ehPerguntaAbertos("relatorio dos atendimentos em aberto separado por operador"), true);
    assert.equal(ehPerguntaAbertos("Quais chamados estão pendentes?"), true);
    assert.equal(ehPerguntaAbertos("Faça um resumo geral da operação"), false);
  });
  it("conta dias inteiros e nunca negativo", () => {
    assert.equal(diasEmAberto("2026-11-30T23:00:00Z", agora), 3);
    assert.equal(diasEmAberto("2026-12-04T10:00:00Z", agora), 0);
  });
  it("agrupa por operador, mais antigos primeiro", () => {
    const g = agruparAbertos([
      { protocolo: "1", operador: "Ana", setor: "Atendimento", contato: "X", status: "aberto", abertoEm: "2026-12-02T12:00:00Z" },
      { protocolo: "2", operador: "Ana", setor: "Atendimento", contato: "Y", status: "aberto", abertoEm: "2026-11-20T12:00:00Z" },
      { protocolo: "3", operador: "", setor: null, contato: null, status: "reaberto", abertoEm: "2026-12-01T12:00:00Z" },
    ], agora);
    assert.equal(g[0].operador, "Ana");
    assert.deepEqual(g[0].itens.map((t) => t.protocolo), ["2", "1"]);
    assert.equal(g[1].operador, "Sem responsável");
    const md = tabelaAbertosMarkdown(g);
    assert.match(md, /3 atendimento\(s\) em aberto/);
    assert.match(md, /\| 2 \| Y \| Atendimento \| aberto \| 20\/11\/2026 \| 13 \|/);
  });
});
