import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  qualificacao, preencher, camposFaltando, montarDocumento, variaveisDe, textoParaHtml, fimVigencia, situacao,
  somaMeses, mascararCpf, mascararDestino, dataExtenso, mesesExtenso, textoVeiculos, gerarCodigo, type DadosContrato,
} from "./contratos";
import { MODELO_CONTRATO_LICENCIAMENTO, MODELO_TERMO_ADESAO } from "./contratos-modelos";

const D = (p: Partial<DadosContrato> = {}): DadosContrato => ({
  tipo_pessoa: "PJ", cliente_nome: "Transportes X Ltda", cliente_documento: "11222333000181", endereco: "Rua A, 10, Centro, Betim/MG, CEP 32600-000",
  representante_nome: "Maria Souza", representante_cpf: "12345678909", planos: ["frotas", "video"], instalacao: "credenciado",
  vigencia_meses: 12, vigencia_inicio: "2026-12-01", veiculos: [{ placa: "abc1d23", marca: "VW", modelo: "Delivery", ano: "2022" }],
  valor_implantacao: "350,00", valor_mensalidade: "189,90", email_cobranca: "fin@x.com", ...p,
});

describe("qualificação e textos", () => {
  it("PJ com representante e PF com dados pessoais", () => {
    assert.equal(qualificacao(D()), "Transportes X Ltda, inscrita no CNPJ sob nº 11.222.333/0001-81, situada à Rua A, 10, Centro, Betim/MG, CEP 32600-000, representada por Maria Souza, inscrito(a) no CPF sob nº 123.456.789-09");
    const pf = qualificacao(D({ tipo_pessoa: "PF", cliente_nome: "João", cliente_documento: "12345678909", estado_civil: "casado", profissao: "motorista", rg: "MG-1" }));
    assert.equal(pf, "João, casado, motorista, RG nº MG-1, inscrito(a) no CPF sob nº 123.456.789-09, residente à Rua A, 10, Centro, Betim/MG, CEP 32600-000");
  });
  it("datas, meses e veículos", () => {
    assert.equal(dataExtenso("2026-12-01"), "1 de dezembro de 2026");
    assert.equal(mesesExtenso(12), "12 (doze) meses");
    assert.equal(textoVeiculos([{ placa: "abc1d23", chassi: "9BW", marca: "VW", modelo: "Delivery", ano: "2022" }]), "1. Placa ABC1D23 — Chassi 9BW — VW Delivery — Ano 2022");
  });
  it("marca os planos e a instalação", () => {
    const v = variaveisDe(D());
    assert.equal(v["x:plano_frotas"], "(X)");
    assert.equal(v["x:plano_simples"], "( )");
    assert.equal(v["x:instalacao_credenciado"], "(X)");
    assert.match(v.remuneracao, /Implantação de R\$ 350,00; mensalidade de R\$ 189,90/);
  });
});

describe("preenchimento dos modelos", () => {
  it("troca campos e deixa linha nos vazios", () => {
    assert.equal(preencher("A {{a}} B {{ b }}", { a: "1" }), "A 1 B __________");
    assert.deepEqual(camposFaltando("{{a}} {{b}} {{a}}", { a: "x" }), ["b"]);
  });
  it("os modelos reais montam sem campo desconhecido e mantêm a cláusula de assinatura eletrônica", () => {
    const { html, faltando } = montarDocumento(MODELO_CONTRATO_LICENCIAMENTO, MODELO_TERMO_ADESAO, D({
      equipamentos: "Rastreador", kit_instalacao: "Kit frota", valor_visita_frustrada: "80,00", valor_telemetria: "1", valor_identificador: "1",
      valor_modulo_camera: "1", valor_camera_motorista: "1", valor_cracha: "1",
    }));
    assert.deepEqual(faltando, []);
    assert.ok(html.includes("ANEXO I"));
    assert.ok(html.includes("art. 10 §2º"));
    assert.ok(html.includes("(X) Licenciamento de Rastreamento de Frotas"));
    assert.ok(!html.includes("{{"));
    assert.ok(html.includes("12 (doze) meses, com início a partir de 1 de dezembro de 2026"));
  });
  it("aponta o que falta no termo", () => {
    const { faltando } = montarDocumento(MODELO_CONTRATO_LICENCIAMENTO, MODELO_TERMO_ADESAO, D());
    assert.ok(faltando.includes("valor_cracha"));
    assert.ok(faltando.includes("equipamentos"));
  });
  it("HTML escapa e cria títulos", () => {
    assert.equal(textoParaHtml("CLÁUSULA PRIMEIRA - DO OBJETO\n\n1.1. a <b>"), "<h3>CLÁUSULA PRIMEIRA - DO OBJETO</h3>\n<p>1.1. a &lt;b&gt;</p>");
  });
});

describe("vigência e situação", () => {
  it("soma meses respeitando fim do mês", () => {
    assert.equal(somaMeses("2026-01-31", 1), "2026-02-28");
    assert.equal(somaMeses("2026-12-01", 12), "2027-12-01");
  });
  it("renovação automática avança o período", () => {
    assert.equal(fimVigencia("2024-03-10", 12, true, "2026-11-21"), "2027-03-10");
    assert.equal(fimVigencia("2024-03-10", 12, false, "2026-11-21"), "2025-03-10");
  });
  it("situação", () => {
    assert.equal(situacao({ status: "enviado" }, "2026-11-21"), "enviado");
    assert.equal(situacao({ status: "assinado", vigencia_inicio: "2026-01-10", vigencia_meses: 12, renovacao_automatica: false }, "2026-11-21"), "vencendo");
    assert.equal(situacao({ status: "assinado", vigencia_inicio: "2026-06-10", vigencia_meses: 12 }, "2026-11-21"), "vigente");
    assert.equal(situacao({ status: "assinado", vigencia_inicio: "2024-01-10", vigencia_meses: 12, renovacao_automatica: false }, "2026-11-21"), "encerrado");
  });
});

describe("máscaras e código", () => {
  it("mascara CPF e destino", () => {
    assert.equal(mascararCpf("123.456.789-09"), "***.456.789-**");
    assert.equal(mascararDestino("31999998888"), "(**) *****-8888");
    assert.equal(mascararDestino("joao@empresa.com"), "jo***@empresa.com");
  });
  it("código sempre com 6 dígitos", () => {
    assert.equal(gerarCodigo(() => 0.000001), "000001");
    assert.equal(gerarCodigo(() => 0.999999).length, 6);
  });
});

import { htmlParaBlocos, textoSeguroPdf, telefoneInternacional } from "./contratos";
describe("PDF e Autentique", () => {
  it("HTML volta a blocos", () => {
    const b = htmlParaBlocos('<section><h2>ANEXO I</h2>\n<h3>CLÁUSULA</h3>\n<p>a &lt;b&gt;<br/>c &amp; d</p></section>');
    assert.deepEqual(b, [{ tipo: "h2", texto: "ANEXO I" }, { tipo: "h3", texto: "CLÁUSULA" }, { tipo: "p", texto: "a <b>\nc & d" }]);
  });
  it("texto seguro para a fonte do PDF", () => {
    assert.equal(textoSeguroPdf("Ação – “ok”  item ☺"), "Ação – “ok” • item ");
  });
  it("telefone internacional", () => {
    assert.equal(telefoneInternacional("(31) 99999-8888"), "+5531999998888");
    assert.equal(telefoneInternacional("5531999998888"), "+5531999998888");
    assert.equal(telefoneInternacional("123"), null);
  });
});

import { documentoDoWebhook } from "./contratos";
describe("webhook do Autentique", () => {
  it("document.* com o recurso direto em data", () => {
    assert.deepEqual(documentoDoWebhook({ event: { type: "document.finished", data: { object: "document", id: "asc7d2" } } }), { tipo: "document.finished", docId: "asc7d2" });
  });
  it("signature.* traz o documento em data.document", () => {
    assert.deepEqual(documentoDoWebhook({ event: { type: "signature.accepted", data: { object: "signature", public_id: "f89", document: "doc1" } } }), { tipo: "signature.accepted", docId: "doc1" });
  });
  it("formato com o recurso dentro de data.object", () => {
    assert.equal(documentoDoWebhook({ event: { type: "signature.viewed", data: { object: { public_id: "x", document: { id: "doc2" } } } } }).docId, "doc2");
    assert.equal(documentoDoWebhook({ event: { type: "document.updated", data: { object: { id: "doc3" } } } }).docId, "doc3");
  });
  it("sem documento fica nulo", () => {
    assert.equal(documentoDoWebhook({ event: { type: "member.created", data: { user: {} } } }).docId, null);
  });
});

import { rotuloDocumento, tipoDoDocumento, validarSignatariosTermo } from "./contratos";

it("rótulo de contrato e termo", () => {
  assert.equal(rotuloDocumento({ numero: 12 }), "Contrato nº 12");
  assert.equal(rotuloDocumento({ numero: 15, tipo_documento: "termo", modelo_termo_nome: "Termo aditivo" }), "Termo aditivo nº 15");
  assert.equal(rotuloDocumento({ numero: 16, tipo_documento: "termo" }), "Termo nº 16");
  assert.equal(tipoDoDocumento({}), "contrato");
});

it("valida quem assina o termo anexado", () => {
  assert.equal(validarSignatariosTermo([{ nome: "Ana Souza", email: "ana@x.com.br" }]), null);
  assert.equal(validarSignatariosTermo([{ nome: "Ana Souza", telefone: "(31) 99999-1234" }]), null);
  assert.equal(validarSignatariosTermo([{ nome: "Ana Souza", email: "ana@x.com", telefone: "31999991234" }, { nome: "Bruno Lima", email: "b@y.com" }]), null);
  assert.match(validarSignatariosTermo([])!, /ao menos uma/);
  assert.match(validarSignatariosTermo([{ nome: "Ana Souza" }])!, /e-mail ou WhatsApp/);
  assert.match(validarSignatariosTermo([{ nome: "Ana Souza", email: "ana@" }])!, /E-mail inválido/);
  assert.match(validarSignatariosTermo([{ nome: "Ana Souza", telefone: "1234" }])!, /WhatsApp inválido/);
  assert.match(validarSignatariosTermo([{ nome: "Ana Souza", email: "a@x.com" }, { nome: "Ana S.", email: "A@x.com" }])!, /repetido/);
});

import { contratoParaReferencia, ehTermoCiencia, montarTermoCiencia, tacitoVencido, textoContratoReferencia } from "./contratos";
import { MODELO_TERMO_CIENCIA } from "./contratos-modelos";

describe("termo de ciência", () => {
  it("cita o contrato anterior e preenche cliente e data", () => {
    const d = D({ modelo: "termo_ciencia", data_documento: "2026-12-22", contrato_referencia: { id: "c1", numero: 12, enviado_em: "2026-11-10T13:00:00Z" } });
    const r = montarTermoCiencia(MODELO_TERMO_CIENCIA, d);
    assert.deepEqual(r.faltando, []);
    assert.match(r.html, /Transportes X Ltda, inscrito\(a\) no CPF\/CNPJ sob nº 11\.222\.333\/0001-81/);
    assert.match(r.html, /o Contrato nº 12, encaminhado em 10\/11\/2026/);
    assert.match(r.html, /22 de dezembro de 2026/);
    assert.doesNotMatch(r.html, /ANEXO I/);
    assert.equal(textoContratoReferencia(null), "o instrumento contratual");
  });
  it("escolhe o contrato enviado mais recente do mesmo cliente", () => {
    const lista = [
      { id: "a", numero: 5, status: "assinado", enviado_em: "2026-01-01T00:00:00Z", cliente_documento: "11.222.333/0001-81", tipo_documento: "contrato" },
      { id: "b", numero: 9, status: "enviado", enviado_em: "2026-11-01T00:00:00Z", cliente_documento: "11222333000181", tipo_documento: "contrato" },
      { id: "c", numero: 10, status: "rascunho", enviado_em: null, cliente_documento: "11222333000181", tipo_documento: "contrato" },
      { id: "d", numero: 11, status: "enviado", enviado_em: "2026-12-01T00:00:00Z", cliente_documento: "11222333000181", tipo_documento: "termo" },
      { id: "e", numero: 12, status: "enviado", enviado_em: "2026-12-05T00:00:00Z", cliente_documento: "99999999000199", tipo_documento: "contrato" },
    ];
    assert.equal(contratoParaReferencia(lista, "11222333000181")?.id, "b");
    assert.equal(contratoParaReferencia(lista, "123"), null);
  });
  it("vira aceito tácito só depois de 5 dias corridos enviado", () => {
    const c = { status: "enviado", enviado_em: "2026-12-10T12:00:00Z", dados: { modelo: "termo_ciencia" } };
    assert.equal(ehTermoCiencia(c), true);
    assert.equal(tacitoVencido(c, "2026-12-15T11:59:00Z"), false);
    assert.equal(tacitoVencido(c, "2026-12-15T12:00:00Z"), true);
    assert.equal(tacitoVencido({ ...c, status: "assinado" }, "2026-12-30T00:00:00Z"), false);
    assert.equal(tacitoVencido({ ...c, dados: {} }, "2026-12-30T00:00:00Z"), false);
  });
});
