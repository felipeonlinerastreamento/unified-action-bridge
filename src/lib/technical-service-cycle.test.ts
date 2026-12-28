import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { categoriaTravaAResolver, protocoloPadraoAoFinalizar, PROTOCOLO_NOVO, filtroBuscaProtocolo, protocoloExato, canFinalizeProtocol, ensureProtocolPrefix, isNoResponseDue, motivoProtocoloForaDaBusca, protocolAcceptsTest, protocolAfterTest, protocolPrefix, termActions } from "./technical-service-cycle";

describe("ciclo do serviço técnico", () => {
  it("cabeçalho da solicitação tem só protocolo e cliente", () => {
    assert.equal(protocolPrefix({ protocol: "11071", clientName: "Raja Aluguel" }), "Número do protocolo: #11071\nCliente: Raja Aluguel");
  });
  it("cabeçalho não pode ser removido nem duplicado", () => {
    const p = "Número do protocolo: #11071\nCliente: Raja Aluguel";
    assert.equal(ensureProtocolPrefix("trocar chip", p), `${p}\ntrocar chip`);
    assert.equal(ensureProtocolPrefix(`Protocolo: #1\nCliente: X\ntrocar chip`, p), `${p}\ntrocar chip`);
    assert.equal(ensureProtocolPrefix(`Protocolo #1 – antigo\ntrocar chip`, p), `${p}\ntrocar chip`);
    assert.equal(ensureProtocolPrefix("", p), p);
  });
  it("enviar solicitação só após aceite", () => {
    assert.equal(termActions("aceito", true).sendRequest, true);
    assert.equal(termActions("pendente", true).sendRequest, false);
  });
  it("recusa permite reenviar, outro termo ou encerrar", () => {
    const r = termActions("recusado", true);
    assert.ok(r.reissue && r.newTerm && r.closeByRefusal);
  });
  it("aviso de 8h sem resposta", () => {
    const now = new Date("2026-11-20T18:00:00Z");
    assert.equal(isNoResponseDue("2026-11-20T10:00:00Z", "pendente", now), true);
    assert.equal(isNoResponseDue("2026-11-20T10:01:00Z", "pendente", now), false);
    assert.equal(isNoResponseDue("2026-11-20T01:00:00Z", "aceito", now), false);
  });
  it("teste exige protocolo técnico aberto", () => {
    assert.notEqual(protocolAcceptsTest(null), null);
    assert.notEqual(protocolAcceptsTest({ status: "aberto", tech_stage: null }), null);
    assert.notEqual(protocolAcceptsTest({ status: "finalizado", tech_stage: "a_resolver" }), null);
    assert.equal(protocolAcceptsTest({ status: "aberto", tech_stage: "aguardando_agendamento" }), null);
  });
  it("teste parcial mantém protocolo; concluído finaliza", () => {
    assert.equal(protocolAfterTest("parcial").finalize, false);
    assert.deepEqual(protocolAfterTest("concluido"), { finalize: true, stage: "concluido" });
  });
  it("atendente não finaliza fora do fluxo; gestor com justificativa", () => {
    assert.equal(canFinalizeProtocol({ isManager: false, reason: "justificativa longa" }), false);
    assert.equal(canFinalizeProtocol({ isManager: true, reason: "curta" }), false);
    assert.equal(canFinalizeProtocol({ isManager: true, reason: "cliente pediu por telefone" }), true);
  });
});

import { separarCabecalho } from "./technical-service-cycle";
describe("cabeçalho do Seu Instalador", () => {
  it("separa e repõe o cabeçalho mesmo depois de outra linha", () => {
    const p = "Número do protocolo: #00012\nCliente: ACME";
    assert.equal(ensureProtocolPrefix(`Técnico sugerido: João\n${p}\n• Placa: ABC1D23`, p), `${p}\nTécnico sugerido: João\n• Placa: ABC1D23`);
    assert.deepEqual(separarCabecalho(`${p}\n• Placa: ABC1D23`), { cabecalho: p, resto: "• Placa: ABC1D23" });
  });
});

describe("Agendamento fica a resolver", () => {
  it("só a categoria Agendamento trava em a resolver", () => {
    assert.equal(categoriaTravaAResolver("Agendamento"), true);
    assert.equal(categoriaTravaAResolver(" agendamento "), true);
    assert.equal(categoriaTravaAResolver("Envio correio/Agendamento"), false);
    assert.equal(categoriaTravaAResolver("Teste de Equipamento"), false);
    assert.equal(categoriaTravaAResolver(null), false);
  });
});

describe("busca do protocolo de abertura", () => {
  it("número busca o protocolo por igualdade (protocol_number é inteiro)", () => {
    assert.equal(filtroBuscaProtocolo("12426"), "protocol_number.eq.12426,plate.ilike.%12426%,contact_name.ilike.%12426%");
    assert.equal(filtroBuscaProtocolo("#12426")?.startsWith("protocol_number.eq.12426,"), true);
  });
  it("placa ou nome não usa protocol_number; placa com hífen também busca sem", () => {
    assert.equal(filtroBuscaProtocolo("UAG-7F62"), "plate.ilike.%UAG-7F62%,contact_name.ilike.%UAG-7F62%,plate.ilike.%UAG7F62%");
    assert.equal(filtroBuscaProtocolo("Via, (x)"), "plate.ilike.%Via x%,contact_name.ilike.%Via x%,plate.ilike.%Viax%");
    assert.equal(filtroBuscaProtocolo("   "), null);
  });
});

describe("seleção automática do protocolo", () => {
  const lista = [{ id: "a", protocol_number: 12426 }, { id: "b", protocol_number: 124260 }];
  it("número exato seleciona", () => {
    assert.equal(protocoloExato("12426", lista)?.id, "a");
    assert.equal(protocoloExato(" #12426 ", lista)?.id, "a");
  });
  it("número parcial, placa ou nada não selecionam", () => {
    assert.equal(protocoloExato("1242", lista), null);
    assert.equal(protocoloExato("UAG7F62", lista), null);
    assert.equal(protocoloExato("12426", []), null);
  });
});

describe("finalizar com vários protocolos abertos no mesmo contato", () => {
  const agora = Date.parse("2026-12-22T16:22:00Z");
  const tecnicoAntigo = { id: "12800", tech_stage: "a_resolver", created_at: "2026-12-18T19:53:55Z" };
  const tecnicoDeHoje = { id: "12900", tech_stage: "aguardando_agendamento", created_at: "2026-12-22T15:00:00Z" };
  const comum = { id: "12950", tech_stage: null, created_at: "2026-12-20T10:00:00Z" };
  it("sem protocolo aberto: protocolo novo", () => {
    assert.equal(protocoloPadraoAoFinalizar([], agora), PROTOCOLO_NOVO);
  });
  it("só protocolo técnico de dias atrás: protocolo novo (sai a avaliação, técnico fica aberto)", () => {
    assert.equal(protocoloPadraoAoFinalizar([tecnicoAntigo], agora), PROTOCOLO_NOVO);
  });
  it("protocolo técnico aberto nesta conversa: continua nele", () => {
    assert.equal(protocoloPadraoAoFinalizar([tecnicoAntigo, tecnicoDeHoje], agora), "12900");
  });
  it("protocolo comum aberto tem preferência sobre o técnico", () => {
    assert.equal(protocoloPadraoAoFinalizar([tecnicoDeHoje, comum, tecnicoAntigo], agora), "12950");
  });
  it("explica o protocolo que a busca do teste não trouxe", () => {
    assert.match(motivoProtocoloForaDaBusca(12898, { plate: "RTW8E87", status: "finalizado", tech_stage: "concluido", closed_at: "2026-12-28T12:10:18Z" }), /#12898 \(placa RTW8E87\) já foi finalizado em 28\/12\/2026/);
    assert.equal(motivoProtocoloForaDaBusca(5, null), "Protocolo #5 não encontrado.");
    assert.match(motivoProtocoloForaDaBusca(7, { status: "aberto", tech_stage: null }), /não é de serviço técnico/);
  });
});
