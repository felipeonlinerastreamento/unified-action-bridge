import { test } from "node:test";
import assert from "node:assert/strict";
import { CARGO_TECNICO_SI, lerTecnicosSi, planejarTecnicos } from "./rh-tecnicos-si";

test("lê a lista do Seu Instalador e ignora inativos", () => {
  const l = lerTecnicosSi({ data: [
    { id: "t1", name: "Marcos Silva", phone: "31999990000" },
    { id: "t2", nome: "João", active: false },
    { id: "t3", name: "Ana", status: "Inativo" },
    { id: "", name: "Sem id" },
    { id: "t4", name: "Pedro", email: "p@x.com", document: "123" },
  ] });
  assert.deepEqual(l.map((t) => t.id), ["t1", "t4"]);
  assert.equal(l[0].telefone, "31999990000");
  assert.equal(l[1].cpf, "123");
  assert.deepEqual(lerTecnicosSi([{ id: 9, name: "X" }]).map((t) => t.id), ["9"]);
});

test("planeja criar, ligar por nome e atualizar", () => {
  const tec = [
    { id: "t1", nome: "Marcos Silva", telefone: "319", email: null, cpf: null },
    { id: "t2", nome: "José Souza", telefone: null, email: null, cpf: null },
    { id: "t3", nome: "Paulo Lima", telefone: null, email: null, cpf: null },
  ];
  const fichas = [
    { id: "f1", nome: "Jose  Souza", telefone: "", cargo: "Técnico" },                // liga pelo nome
    { id: "f2", nome: "Paulo L.", si_tecnico_id: "t3", user_id: "u1", cargo: null },   // já ligado, usuário do sistema
  ];
  const p = planejarTecnicos(tec, fichas);
  assert.deepEqual(p.criar.map((c) => c.si_tecnico_id), ["t1"]);
  assert.equal(p.criar[0].cargo, CARGO_TECNICO_SI);
  assert.deepEqual(p.atualizar, [
    { id: "f1", mudancas: { si_tecnico_id: "t2", nome: "José Souza" } },
    { id: "f2", mudancas: { cargo: CARGO_TECNICO_SI } },
  ]);
});

test("nome repetido não liga sozinho", () => {
  const p = planejarTecnicos(
    [{ id: "t1", nome: "Ana", telefone: null, email: null, cpf: null }],
    [{ id: "f1", nome: "Ana" }, { id: "f2", nome: "ana" }],
  );
  assert.equal(p.criar.length, 1);
  assert.equal(p.atualizar.length, 0);
});
