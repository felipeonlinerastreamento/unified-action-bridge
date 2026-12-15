import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { dataSP, diasDesde, montarExtrasCarteira, type EntradaExtras } from "./posvenda-carteira-extras";

const base = (): EntradaExtras => ({
  carteira: [
    { id: "c1", documento: "11222333000181", nome: "Transportes Alfa Ltda", ultimo_contato_em: "2026-11-01" },
    { id: "c2", documento: "99888777000100", nome: "Beta Locadora", ultimo_contato_em: null },
  ],
  empresas: [
    { id: "e1", name: "Alfa Transportes", cnpj: "11.222.333/0001-81", segmento: "Transporte de cargas" },
    { id: "e2", name: "Beta Locadora", cnpj: null, segmento: " Locadora de veículos " },
  ],
  equipamentos: [],
  oportunidades: [],
  notasOportunidade: [],
  projetos: [],
  comentariosProjeto: [],
  reunioes: [],
});

describe("montarExtrasCarteira", () => {
  it("pega o segmento da empresa pelo CNPJ e, sem CNPJ, pelo nome", () => {
    const m = montarExtrasCarteira(base());
    assert.equal(m.get("c1")!.segmento, "Transporte de cargas");
    assert.equal(m.get("c1")!.empresa_id, "e1");
    assert.equal(m.get("c2")!.segmento, "Locadora de veículos");
  });

  it("não liga pelo nome quando duas empresas têm o mesmo nome", () => {
    const e = base();
    e.empresas.push({ id: "e3", name: "Beta Locadora", cnpj: null, segmento: "Outros" });
    assert.equal(montarExtrasCarteira(e).get("c2")!.segmento, null);
  });

  it("conta só equipamentos vinculados, pelo nome da carteira ou da empresa", () => {
    const e = base();
    e.equipamentos = [
      { cliente: "TRANSPORTES ALFA LTDA", status: "Vinculado" },
      { cliente: "Alfa Transportes", status: "Vinculado" },
      { cliente: "Transportes Alfa", status: "Disponível" },
      { cliente: "Beta Locadora", status: "Vinculado" },
      { cliente: "Outro Cliente", status: "Vinculado" },
      { cliente: null, status: "Vinculado" },
    ];
    const m = montarExtrasCarteira(e);
    assert.equal(m.get("c1")!.veiculos, 2);
    assert.equal(m.get("c2")!.veiculos, 1);
  });

  it("último contato: o mais recente entre carteira, reunião, oportunidade e projeto", () => {
    const e = base();
    e.reunioes = [{ carteira_id: "c1", realizada_em: "2026-11-20T15:00:00Z" }];
    e.oportunidades = [
      { id: "o1", carteira_id: null, company_id: null, cnpj: "11222333000181", company_name: null, title: "Câmeras", created_at: "2026-10-01T12:00:00Z", updated_at: "2026-11-25T12:00:00Z" },
      { id: "o2", carteira_id: "c2", company_id: null, cnpj: null, company_name: null, title: "Upsell Beta", created_at: "2026-09-01T12:00:00Z", updated_at: "2026-09-01T12:00:00Z" },
    ];
    e.notasOportunidade = [{ opportunity_id: "o2", created_at: "2026-12-02T13:00:00Z" }];
    e.projetos = [{ id: "p1", opportunity_id: "o1", company_id: null, company_name: null, title: "Online 360 Alfa", created_at: "2026-11-26T12:00:00Z", updated_at: "2026-11-26T12:00:00Z" }];
    e.comentariosProjeto = [{ projeto_id: "p1", created_at: "2026-12-10T12:00:00Z" }];
    const m = montarExtrasCarteira(e);
    assert.deepEqual(
      [m.get("c1")!.ultimo_contato_em, m.get("c1")!.ultimo_contato_origem, m.get("c1")!.ultimo_contato_ref],
      ["2026-12-10", "projeto", "Online 360 Alfa"],
    );
    assert.deepEqual([m.get("c2")!.ultimo_contato_em, m.get("c2")!.ultimo_contato_origem], ["2026-12-02", "oportunidade"]);
  });

  it("projeto sem oportunidade liga pela empresa do cadastro ou pelo nome", () => {
    const e = base();
    e.projetos = [
      { id: "p1", opportunity_id: null, company_id: "e1", company_name: null, title: "P1", created_at: "2026-12-01T12:00:00Z", updated_at: null },
      { id: "p2", opportunity_id: null, company_id: null, company_name: "Beta Locadora LTDA", title: "P2", created_at: "2026-12-03T12:00:00Z", updated_at: null },
    ];
    const m = montarExtrasCarteira(e);
    assert.equal(m.get("c1")!.ultimo_contato_em, "2026-12-01");
    assert.equal(m.get("c2")!.ultimo_contato_em, "2026-12-03");
  });

  it("sem nenhum registro, último contato fica vazio", () => {
    const m = montarExtrasCarteira(base());
    assert.equal(m.get("c2")!.ultimo_contato_em, null);
    assert.equal(m.get("c2")!.ultimo_contato_origem, null);
    assert.equal(m.get("c1")!.ultimo_contato_origem, "carteira");
  });
});

describe("datas", () => {
  it("converte timestamp para a data de São Paulo", () => {
    assert.equal(dataSP("2026-12-15T02:00:00Z"), "2026-12-14");
    assert.equal(dataSP("2026-12-15"), "2026-12-15");
    assert.equal(dataSP(null), null);
  });
  it("conta dias desde o contato", () => {
    assert.equal(diasDesde("2026-12-10", "2026-12-15"), 5);
    assert.equal(diasDesde(null, "2026-12-15"), null);
  });
});
