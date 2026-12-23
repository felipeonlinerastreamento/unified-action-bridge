import { test } from "node:test";
import assert from "node:assert/strict";
import { agruparPorCliente, chaveClienteContrato } from "./contratos-duplicados.ts";

const c = (numero: number, extra: Record<string, any> = {}) => ({
  id: `id${numero}`, numero, status: "nao_assinado", provedor: "gsystem", cliente_documento: "11642487000122",
  categoria: "cliente", tipo_documento: null, dados: { tipo_gsystem: "contrato" }, ...extra,
});

test("junta os documentos do mesmo CNPJ no menor número quando nenhum está assinado", () => {
    const g = agruparPorCliente([c(37), c(35), c(36, { dados: { tipo_gsystem: "adesao" } })]);
    assert.deepEqual([...g.documentos.keys()], ["id35"]);
    assert.deepEqual(g.documentos.get("id35")!.map((x) => x.numero), [35, 36, 37]);
    assert.equal(g.principalDe.get("id36"), "id35");
    assert.equal(g.principalDe.has("id35"), false);
  });

test("o principal é o contrato assinado, antes do termo de adesão assinado", () => {
    const g = agruparPorCliente([c(38, { dados: { tipo_gsystem: "adesao" }, status: "assinado" }), c(43, { status: "assinado" }), c(52, { status: "assinado", dados: { tipo_gsystem: "aditivo" } })]);
    assert.deepEqual([...g.documentos.keys()], ["id43"]);
    assert.deepEqual(g.documentos.get("id43")!.map((x) => x.numero), [43, 38, 52]);
  });

test("não agrupa documento sozinho, sem CPF/CNPJ, cancelado, pendente de envio ou de outra categoria", () => {
    const g = agruparPorCliente([
      c(1), c(2, { cliente_documento: "" }), c(3, { cliente_documento: "" }), c(4, { status: "cancelado" }),
      c(5, { provedor: "proprio", status: "rascunho" }), c(6, { provedor: "autentique", status: "enviado" }),
      c(7, { categoria: "fornecedor" }), c(8, { cliente_documento: "54955224000429" }),
    ]);
    assert.equal(g.documentos.size, 0);
  });

test("documento do GSystem ligado ao Autentique continua fora (já está no outro)", () => {
    const g = agruparPorCliente([c(1), c(2, { dados: { mesmo_que: "x" } })]);
    assert.equal(g.documentos.size, 0);
  });

test("chave usa só os dígitos do CPF/CNPJ", () => {
    assert.equal(chaveClienteContrato(c(1, { cliente_documento: "11.642.487/0001-22" })), "cliente:11642487000122");
    assert.equal(chaveClienteContrato(c(1, { cliente_documento: "123" })), null);
  });
