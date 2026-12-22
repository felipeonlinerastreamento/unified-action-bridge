import { test } from "node:test";
import assert from "node:assert/strict";
import { contatoPadrao, contatosDaEmpresa, empresaCombina, tipoPessoaDoDocumento } from "./contratos-empresas";
import { conferirIdentificacao } from "./contratos";

const E = (o: any = {}) => ({ id: "1", name: "Transportes Ação", cnpj: "11.222.333/0001-81", ...o });

test("contatos com canal e o principal escolhido", () => {
  const l = contatosDaEmpresa(E({ contacts: [
    { name: "Sem canal" },
    { name: "Ana", phone: "(31) 99999-0000", email: "ana@x.com" },
    { name: "Bruno", email: "b@x.com", is_prime: true },
  ] }));
  assert.deepEqual(l.map((c) => c.nome), ["Ana", "Bruno"]);
  assert.equal(contatoPadrao(l)?.nome, "Bruno");
  assert.equal(contatoPadrao(l.filter((c) => !c.principal))?.nome, "Ana");
});
test("sem contatos usa telefone e e-mail da empresa", () => {
  const l = contatosDaEmpresa(E({ contacts: [], phone: "3133334444", emails: ["fin@x.com"] }));
  assert.equal(l.length, 1);
  assert.equal(l[0].nome, "Transportes Ação");
  assert.equal(contatosDaEmpresa(E({ contacts: null })).length, 0);
});
test("tipo de pessoa e busca", () => {
  assert.equal(tipoPessoaDoDocumento("123.456.789-09"), "PF");
  assert.equal(tipoPessoaDoDocumento("11222333000181"), "PJ");
  assert.equal(tipoPessoaDoDocumento("123"), null);
  assert.equal(empresaCombina(E(), "acao"), true);
  assert.equal(empresaCombina(E(), "222.333"), true);
  assert.equal(empresaCombina(E(), "vale"), false);
});
test("abre o link com o CPF do signatário ou, sem ele, o CPF/CNPJ do cliente", () => {
  assert.equal(conferirIdentificacao({ signatario_cpf: "12345678909", cliente_documento: "11222333000181" }, "123.456.789-09"), true);
  assert.equal(conferirIdentificacao({ signatario_cpf: "12345678909", cliente_documento: "11222333000181" }, "11222333000181"), false);
  assert.equal(conferirIdentificacao({ signatario_cpf: null, cliente_documento: "11222333000181" }, "11.222.333/0001-81"), true);
  assert.equal(conferirIdentificacao({ signatario_cpf: "", cliente_documento: "" }, ""), false);
});

import { mapaStatusEmpresas, statusClienteDoContrato } from "./contratos-empresas";

test("status do cliente do contrato pelo cadastro de Empresas", () => {
  const m = mapaStatusEmpresas([
    { cnpj: "11.222.333/0001-81", is_active: false },
    { cnpj: "11222333000181", is_active: true },   // duplicata ativa vence
    { cnpj: "99.888.777/0001-66", is_active: false },
    { cnpj: "123", is_active: true },
  ]);
  assert.equal(statusClienteDoContrato("11222333000181", m), "Ativo");
  assert.equal(statusClienteDoContrato("99888777000166", m), "Inativo");
  assert.equal(statusClienteDoContrato("12345678909", m), "Sem cadastro");
  assert.equal(statusClienteDoContrato(null, m), "Sem cadastro");
});
