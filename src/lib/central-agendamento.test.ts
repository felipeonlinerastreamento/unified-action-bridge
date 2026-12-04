import { test } from "node:test";
import assert from "node:assert/strict";
import {
  contarPorOrigem,
  ehSetorAgendamento,
  empresaDoCanal,
  entraNaCentral,
  filtrarConversas,
  ordenarConversas,
  placasNoTexto,
  situacaoDaConversa,
  variantesTelefone,
  type ConversaCentral,
} from "./central-agendamento.ts";

function conversa(parcial: Partial<ConversaCentral>): ConversaCentral {
  return {
    id: "c1",
    canalId: "ch1",
    canalNome: "Online",
    empresa: "online",
    contato: "Cliente",
    telefone: "5531999998888",
    avatar: null,
    status: "aguardando",
    situacao: "aguardando",
    setor: "Agendamento",
    responsavelId: null,
    responsavelNome: null,
    ultimaMensagem: null,
    ultimaEm: null,
    ultimaDeMim: false,
    naoLidas: 0,
    placas: [],
    empresaCliente: null,
    ...parcial,
  };
}

test("setor Agendamento aceita variações", () => {
  assert.equal(ehSetorAgendamento("Agendamento"), true);
  assert.equal(ehSetorAgendamento("AGENDAMENTOS"), true);
  assert.equal(ehSetorAgendamento(" agendamento técnico"), true);
  assert.equal(ehSetorAgendamento("Atendimento"), false);
  assert.equal(ehSetorAgendamento(null), false);
});

test("conversa entra na central: todo o Seu Instalador e só o Agendamento da Online", () => {
  assert.equal(entraNaCentral("seu_instalador", "Atendimento"), true);
  assert.equal(entraNaCentral("seu_instalador", null), true);
  assert.equal(entraNaCentral("online", "Agendamento"), true);
  assert.equal(entraNaCentral("online", "Atendimento"), false);
  assert.equal(empresaDoCanal("seu_instalador"), "seu_instalador");
  assert.equal(empresaDoCanal(null), "online");
  assert.equal(empresaDoCanal("qualquer"), "online");
});

test("situação da conversa", () => {
  assert.equal(situacaoDaConversa("finalizado", "u"), "finalizada");
  assert.equal(situacaoDaConversa("aguardando_retorno", null), "finalizada");
  assert.equal(situacaoDaConversa("bot", null), "robo");
  assert.equal(situacaoDaConversa("em_atendimento", "u1"), "em_atendimento");
  assert.equal(situacaoDaConversa("em_atendimento", null), "aguardando");
  assert.equal(situacaoDaConversa("aguardando", null), "aguardando");
});

test("variantes de telefone com e sem 55 e 9º dígito", () => {
  const v = variantesTelefone("+55 (31) 99999-8888");
  for (const esperado of ["5531999998888", "31999998888", "3199998888", "553199998888"]) {
    assert.ok(v.includes(esperado), esperado);
  }
  assert.ok(variantesTelefone("3199998888").includes("31999998888"));
  assert.deepEqual(variantesTelefone("123"), []);
});

test("placas no texto: antiga e Mercosul, sem repetir", () => {
  assert.deepEqual(placasNoTexto("placas ABC-1234, abc1d23 e ABC1234 de novo"), ["ABC1234", "ABC1D23"]);
  assert.deepEqual(placasNoTexto("sem placa aqui 12345"), []);
});

test("filtros: origem, situação, minhas e busca por nome, telefone, placa e mensagem", () => {
  const lista = [
    conversa({ id: "a", contato: "João da Silva", telefone: "5531988887777", placas: ["QWE1A23"] }),
    conversa({ id: "b", empresa: "seu_instalador", contato: "Maria", responsavelId: "u1", situacao: "em_atendimento" }),
    conversa({ id: "c", situacao: "finalizada", contato: "Pedro" }),
    conversa({ id: "d", contato: "Ana", empresaCliente: "Transportes Horizonte" }),
  ];
  const base = { origem: "todas" as const, situacao: "abertas" as const, busca: "" };
  assert.deepEqual(filtrarConversas(lista, base).map((c) => c.id), ["a", "b", "d"]);
  assert.deepEqual(filtrarConversas(lista, { ...base, origem: "seu_instalador" }).map((c) => c.id), ["b"]);
  assert.deepEqual(filtrarConversas(lista, { ...base, situacao: "finalizada" }).map((c) => c.id), ["c"]);
  assert.deepEqual(filtrarConversas(lista, { ...base, minhas: "u1" }).map((c) => c.id), ["b"]);
  assert.deepEqual(filtrarConversas(lista, { ...base, busca: "joao" }).map((c) => c.id), ["a"]);
  assert.deepEqual(filtrarConversas(lista, { ...base, busca: "98888-7777" }).map((c) => c.id), ["a"]);
  assert.deepEqual(filtrarConversas(lista, { ...base, busca: "qwe-1a23" }).map((c) => c.id), ["a"]);
  assert.deepEqual(filtrarConversas(lista, { ...base, busca: "horizonte" }).map((c) => c.id), ["d"]);
  assert.deepEqual(
    filtrarConversas(lista, { ...base, busca: "XYZ9999", idsPorMensagem: new Set(["b"]) }).map((c) => c.id),
    ["b"],
  );
});

test("ordem: não lidas primeiro, depois a mais recente; contagem por origem", () => {
  const lista = [
    conversa({ id: "velha", ultimaEm: "2026-12-04T10:00:00Z" }),
    conversa({ id: "nova", ultimaEm: "2026-12-04T12:00:00Z", empresa: "seu_instalador" }),
    conversa({ id: "naolida", ultimaEm: "2026-12-04T08:00:00Z", naoLidas: 2 }),
    conversa({ id: "fim", situacao: "finalizada" }),
  ];
  assert.deepEqual(ordenarConversas(lista).map((c) => c.id).slice(0, 3), ["naolida", "nova", "velha"]);
  assert.deepEqual(contarPorOrigem(lista), { todas: 3, online: 2, seu_instalador: 1 });
});

test("repasse do webhook: só https e nunca para o próprio webhook do Gestão", async () => {
  const { urlRepasseValida } = await import("./central-agendamento.ts");
  assert.equal(
    urlRepasseValida(" https://www.seuinstalador.com.br/api/public/zapi/webhook?x=1 "),
    "https://www.seuinstalador.com.br/api/public/zapi/webhook?x=1",
  );
  assert.equal(urlRepasseValida("http://www.seuinstalador.com.br/api/public/zapi/webhook"), null);
  assert.equal(urlRepasseValida("https://gestao.onlinerastreamento.com.br/api/public/zapi-webhook/abc?secret=1"), null);
  assert.equal(urlRepasseValida("não é endereço"), null);
  assert.equal(urlRepasseValida(""), null);
});
