import { test } from "node:test";
import assert from "node:assert/strict";
import { chavesDoContrato, ehCopiaLigada, ehPendente, palavrasDistintas, sugerirMesmo } from "./contratos-duplicados.ts";

test("pendentes", () => {
  assert.equal(ehPendente("enviado"), true);
  assert.equal(ehPendente("nao_assinado"), true);
  assert.equal(ehPendente("rascunho"), true);
  assert.equal(ehPendente("assinado"), false);
  assert.equal(ehPendente("vigente"), false);
  assert.equal(ehPendente("cancelado"), false);
  assert.equal(ehPendente("aceito_tacito"), false);
});

test("palavras que distinguem o cliente", () => {
  assert.deepEqual(palavrasDistintas("Contrato Sicoob Uniao [assinado]"), ["sicoob", "uniao"]);
  assert.deepEqual(palavrasDistintas("Termo Adesão Sicoob Uniao"), ["sicoob", "uniao"]);
  assert.deepEqual(palavrasDistintas("Contrato - Online Rastreamento"), []);
});

const aut = (numero: number, cliente_nome: string, emails: string[] = []) => ({
  id: `a${numero}`, numero, provedor: "autentique", cliente_nome, provedor_signatarios: emails.map((email) => ({ email })),
});

test("sugere o contrato do Autentique pelo nome ou pelo domínio de quem assina", () => {
  const lista = [
    aut(4, "Termo Adesão Sicoob Uniao"),
    aut(7, "Contrato - Online Rastreamento", ["alexzica@cfg.com.br", "comercial@onlinerastreamento.com.br"]),
    aut(9, "Contrato Geomin"),
    aut(10, "Rosimeire Viana Pombal, Luciano Simon Batista", ["financeiro@comandoambiental.com.br"]),
  ];
  const sicoob = { id: "g1", numero: 70, provedor: "gsystem", cliente_nome: "Cooperativa de Credito Sicoob Uniao", dados: { arquivo: "Contrato Sicoob Uniao [assinado].pdf" } };
  assert.deepEqual(sugerirMesmo(sicoob, lista).map((x) => x.numero), [4]);
  const cfg = { id: "g2", numero: 71, provedor: "gsystem", cliente_nome: "CFG Construtora", dados: { arquivo: "CFG-TERMO ADITIVO.pdf" } };
  assert.deepEqual(sugerirMesmo(cfg, lista).map((x) => x.numero), [7]);
  const comando = { id: "g3", numero: 72, provedor: "gsystem", cliente_nome: "Comando Ambiental Ltda", dados: { arquivo: "Contrato Comando Gestão [assinado].pdf" } };
  assert.deepEqual(sugerirMesmo(comando, lista).map((x) => x.numero), [10]);
  const outro = { id: "g4", numero: 73, provedor: "gsystem", cliente_nome: "Fossil Ltda", dados: { arquivo: "Contrato Fossil [assinado].pdf" } };
  assert.deepEqual(sugerirMesmo(outro, lista), []);
  assert.equal(chavesDoContrato(aut(1, "x", ["a@gmail.com"])).has("gmail"), false);
});

test("cópia já ligada some da lista", () => {
  assert.equal(ehCopiaLigada({ provedor: "gsystem", dados: { mesmo_que: "a4" } }), true);
  assert.equal(ehCopiaLigada({ provedor: "gsystem", dados: {} }), false);
  assert.equal(ehCopiaLigada({ provedor: "autentique", dados: { mesmo_que: "x" } }), false);
});

test("clientes sem contrato contam só os ativos no GSystem sem documento em nenhuma origem", async () => {
  const { clientesSemContrato } = await import("./contratos-duplicados.ts");
  const g = [
    { nome: "A", situacao: "sem_contrato", ativo_gsystem: true, documento: "11.111.111/0001-11" },
    { nome: "B", situacao: "sem_contrato", ativo_gsystem: true, documento: "22222222000122" },
    { nome: "C", situacao: "assinado", ativo_gsystem: true, documento: "33333333000133" },
    { nome: "D", situacao: "sem_contrato", ativo_gsystem: false, documento: "44444444000144" },
    { nome: "E", situacao: "sem_contrato", ativo_gsystem: true, documento: "55555555000155" },
  ];
  const contratos = [
    { status: "assinado", cliente_documento: "22222222000122" },   // B tem contrato próprio/Autentique
    { status: "cancelado", cliente_documento: "55555555000155" },  // cancelado não conta
  ];
  assert.deepEqual(clientesSemContrato(g, contratos).map((x) => x.nome), ["A", "E"]);
});

test("cada cliente ativo sai como assinado, pendente ou sem contrato", async () => {
  const { clientesAtivosComSituacao } = await import("./contratos-duplicados.ts");
  const g = [
    { nome: "A", situacao: "sem_contrato", ativo_gsystem: true, documento: "111" },
    { nome: "B", situacao: "sem_contrato", ativo_gsystem: true, documento: "222" },
    { nome: "C", situacao: "assinado", ativo_gsystem: true, documento: "333" },
    { nome: "D", situacao: "sem_assinatura", ativo_gsystem: true, documento: "444" },
    { nome: "E", situacao: "sem_contrato", ativo_gsystem: false, documento: "555" },
  ];
  const contratos = [
    { status: "enviado", cliente_documento: "222", numero: 7 },
    { status: "assinado", cliente_documento: "222", numero: 3 },
    { status: "rascunho", cliente_documento: "111", numero: 9, dados: {} },
  ];
  const r = clientesAtivosComSituacao(g, contratos);
  assert.deepEqual(r.map((x) => [x.nome, x.contrato]), [["A", "Pendente"], ["B", "Assinado"], ["C", "Assinado"], ["D", "Pendente"]]);
  assert.deepEqual(r[1].numeros, [3, 7]);
});
