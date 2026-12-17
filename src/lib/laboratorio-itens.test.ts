import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  disponibilidadeDoItem,
  naFilaDoLaboratorio,
  laboratorioCorresponsavel,
  podeConcluirParteLaboratorio,
  normalizarItens,
  passaFiltroSetor,
  pedeRetornoPrevisto,
  servicoUsaLaboratorio,
  textoDisponibilidade,
  textoItens,
} from "./laboratorio-itens";

const estoque = [
  { modelo: "J16 4G", situacao: "disponivel" },
  { modelo: "J16 4G", situacao: "disponivel" },
  { modelo: "J16 4G", situacao: "reservado" },
  { modelo: "J16 4G", situacao: "instalado" },
  { modelo: "ST4955", situacao: "reservado" },
];

describe("itens do laboratório", () => {
  it("conta disponível e reservado do modelo do item", () => {
    const d = disponibilidadeDoItem("Rastreador J16 4G", estoque);
    assert.deepEqual(d, { controlado: true, disponivel: 2, reservado: 1, modelos: ["J16 4G"] });
  });
  it("modelos vinculados no cadastro do item mandam na contagem", () => {
    const est = [...estoque, { modelo: "RADAR FROTA", situacao: "disponivel" }];
    const d = disponibilidadeDoItem({ name: "Telemetria", modelos_estoque: ["Radar Frota"] }, est);
    assert.deepEqual([d.controlado, d.disponivel], [true, 1]);
    assert.equal(disponibilidadeDoItem({ name: "Telemetria" }, est).controlado, false);
    assert.equal(disponibilidadeDoItem({ name: "Telemetria", description: "Radar Frota" }, est).disponivel, 1);
  });
  it("item sem equipamento correspondente não é controlado por série", () => {
    assert.equal(disponibilidadeDoItem("Botão de pânico", estoque).controlado, false);
  });
  it("texto avisa falta de estoque", () => {
    assert.equal(textoDisponibilidade(disponibilidadeDoItem("ST4955", estoque)).tom, "falta");
    assert.equal(textoDisponibilidade(disponibilidadeDoItem("J16", estoque), 3).tom, "falta");
    assert.equal(textoDisponibilidade(disponibilidadeDoItem("J16", estoque), 2).tom, "ok");
    assert.equal(textoDisponibilidade(disponibilidadeDoItem("Chicote", estoque)).tom, "neutro");
  });
  it("junta repetidos e ignora quantidade inválida", () => {
    const r = normalizarItens([
      { itemId: "a", itemName: "J16", quantity: 1 },
      { itemId: "a", itemName: "J16", quantity: 2 },
      { itemId: "b", itemName: "Chip", quantity: 0 },
    ]);
    assert.deepEqual(r, [{ itemId: "a", itemName: "J16", quantity: 3 }]);
    assert.equal(textoItens(r), "3x J16");
  });
  it("só instalação e manutenção passam pelo Laboratório; retirada não pede retorno", () => {
    assert.equal(servicoUsaLaboratorio("instalacao"), true);
    assert.equal(servicoUsaLaboratorio("manutencao"), true);
    assert.equal(servicoUsaLaboratorio("retirada"), false);
    assert.equal(pedeRetornoPrevisto("retirada"), false);
    assert.equal(pedeRetornoPrevisto("instalacao"), false);
  });
  it("chamado do Agendamento com item pendente também está na fila do Laboratório", () => {
    const t = { sector: "Agendamento", status: "aberto", liberacao_items: [{ status: "pendente" }] };
    assert.equal(naFilaDoLaboratorio(t), true);
    assert.equal(passaFiltroSetor(t, "Agendamento"), true);
    assert.equal(passaFiltroSetor(t, "Laboratório"), true);
    assert.equal(passaFiltroSetor(t, "Suporte"), false);
  });
  it("itens já liberados ou chamado finalizado saem da fila", () => {
    assert.equal(naFilaDoLaboratorio({ sector: "Agendamento", status: "aberto", liberacao_items: [{ status: "liberado" }] }), false);
    assert.equal(naFilaDoLaboratorio({ sector: "Agendamento", status: "finalizado", liberacao_items: [{ status: "pendente" }] }), false);
    assert.equal(naFilaDoLaboratorio({ sector: "Agendamento", status: "aberto", retorno_previsto: "2026-12-15" }), true);
    assert.equal(naFilaDoLaboratorio({ sector: "Laboratório", status: "finalizado" }), true);
  });
  it("Laboratório concluiu a parte dele: sai da fila e de corresponsável, o chamado segue aberto", () => {
    const base = { sector: "Agendamento", status: "aberto", retorno_previsto: "2026-12-20" };
    assert.equal(laboratorioCorresponsavel(base), true);
    assert.equal(podeConcluirParteLaboratorio(base), true);
    const concluido = { ...base, laboratorio_concluido_at: "2026-12-15T10:00:00Z", liberacao_items: [{ status: "liberado" }] };
    assert.equal(naFilaDoLaboratorio(concluido), false);
    assert.equal(laboratorioCorresponsavel(concluido), false);
    assert.equal(passaFiltroSetor(concluido, "Agendamento"), true);
    // Item novo pendente volta para o Laboratório mesmo depois de concluído.
    const novoItem = { ...concluido, liberacao_items: [{ status: "liberado" }, { status: "pendente" }] };
    assert.equal(laboratorioCorresponsavel(novoItem), true);
    assert.equal(podeConcluirParteLaboratorio(novoItem), false);
  });
  it("chamado do próprio Laboratório não mostra o Laboratório como corresponsável", () => {
    assert.equal(laboratorioCorresponsavel({ sector: "Laboratório", status: "aberto", liberacao_items: [{ status: "pendente" }] }), false);
  });
});
