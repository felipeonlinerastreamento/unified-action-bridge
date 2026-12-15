import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  chavePeriodo, cnpjConsultavel, lerRespostaCnpj, normalizarCnae, periodosEntre, segmentoPorCnae,
  serieSegmentoPorPessoa, SEM_AUTOR, SEGMENTO_A_DEFINIR, semSegmento, type EventoSegmento,
} from "./segmento-cnae";
import { SEGMENTOS_SUGERIDOS } from "./posvenda-carteira-extras";

describe("segmentoPorCnae", () => {
  it("transporte: cargas × passageiros", () => {
    assert.equal(segmentoPorCnae(4930202), "Transporte de cargas");
    assert.equal(segmentoPorCnae("4921-3/01"), "Transporte de passageiros");
    assert.equal(segmentoPorCnae("4929901"), "Transporte de passageiros");
    assert.equal(segmentoPorCnae("5211701"), "Logística");
  });
  it("locação de veículos", () => {
    assert.equal(segmentoPorCnae("7711000"), "Locadora de veículos");
  });
  it("divisões", () => {
    assert.equal(segmentoPorCnae("0111301"), "Agronegócio");
    assert.equal(segmentoPorCnae(111301), "Agronegócio");
    assert.equal(segmentoPorCnae("0710301"), "Mineração");
    assert.equal(segmentoPorCnae("1011201"), "Indústria");
    assert.equal(segmentoPorCnae("3600601"), "Saneamento e energia");
    assert.equal(segmentoPorCnae("4120400"), "Construção civil");
    assert.equal(segmentoPorCnae("4681801"), "Distribuição");
    assert.equal(segmentoPorCnae("4711302"), "Varejo");
    assert.equal(segmentoPorCnae("8411600"), "Órgão público");
    assert.equal(segmentoPorCnae("6201501"), "Serviços");
  });
  it("sem CNAE", () => {
    assert.equal(segmentoPorCnae(null), null);
    assert.equal(segmentoPorCnae(""), null);
    assert.equal(normalizarCnae("123456789"), null);
  });
  it("sempre devolve um nome da lista de sugestões", () => {
    for (let div = 1; div <= 99; div++) {
      const s = segmentoPorCnae(`${String(div).padStart(2, "0")}00000`);
      if (s) assert.ok(SEGMENTOS_SUGERIDOS.includes(s), s);
    }
  });
});

describe("CNPJ", () => {
  it("só consulta 14 dígitos", () => {
    assert.equal(cnpjConsultavel("11.222.333/0001-81"), true);
    assert.equal(cnpjConsultavel("123.456.789-00"), false);
    assert.equal(cnpjConsultavel(null), false);
  });
  it("lê a resposta", () => {
    const d = lerRespostaCnpj({ cnae_fiscal: 4930202, cnae_fiscal_descricao: "Transporte rodoviário de carga", razao_social: "ALFA LTDA", descricao_situacao_cadastral: "ATIVA" });
    assert.deepEqual(d, { cnae: "4930202", cnaeDescricao: "Transporte rodoviário de carga", razaoSocial: "ALFA LTDA", situacao: "ATIVA" });
    assert.equal(lerRespostaCnpj({}).cnae, null);
  });
});

describe("períodos", () => {
  it("semana começa na segunda", () => {
    assert.equal(chavePeriodo("2026-12-15", "semana"), "2026-12-14"); // terça → segunda
    assert.equal(chavePeriodo("2026-12-20", "semana"), "2026-12-14"); // domingo → segunda anterior
    assert.equal(chavePeriodo("2026-12-15", "mes"), "2026-12");
  });
  it("lista os períodos sem pular", () => {
    assert.deepEqual(periodosEntre("2026-12-13", "2026-12-15", "dia"), ["2026-12-13", "2026-12-14", "2026-12-15"]);
    assert.deepEqual(periodosEntre("2026-12-13", "2026-12-15", "semana"), ["2026-12-07", "2026-12-14"]);
  });
});

describe("serieSegmentoPorPessoa", () => {
  const ev = (id: string, created_at: string, por: string | null, ant: string | null, novo: string | null, emp = id): EventoSegmento => ({
    id, created_at, alterado_por: por, company_id: emp, company_name: null, segmento_anterior: ant, segmento_novo: novo,
  });
  const nomes = new Map([["u1", "Ana"], ["u2", "Bruno"]]);
  it("conta por pessoa e dia, ignora o que não mudou e o que está fora do período", () => {
    const s = serieSegmentoPorPessoa([
      ev("1", "2026-12-14T13:00:00Z", "u1", null, "Logística"),
      ev("2", "2026-12-14T15:00:00Z", "u1", null, "Varejo"),
      ev("3", "2026-12-15T12:00:00Z", "u2", "Varejo", "Indústria"),
      ev("4", "2026-12-15T12:00:00Z", "u2", "Varejo", " Varejo "), // não mudou
      ev("5", "2026-12-10T12:00:00Z", "u2", null, "Varejo"), // fora
      ev("6", "2026-12-15T02:00:00Z", null, null, "Serviços"), // 23h do dia 14 em SP
    ], nomes, "2026-12-14", "2026-12-15", "dia");
    assert.equal(s.total, 4);
    assert.deepEqual(s.pessoas, ["Ana", "Bruno", SEM_AUTOR]);
    assert.deepEqual(s.linhas, [
      { periodo: "2026-12-14", total: 3, Ana: 2, Bruno: 0, [SEM_AUTOR]: 1 },
      { periodo: "2026-12-15", total: 1, Ana: 0, Bruno: 1, [SEM_AUTOR]: 0 },
    ]);
    assert.deepEqual(s.ranking[0], { pessoa: "Ana", total: 2, empresas: 2 });
  });
});

describe("A definir", () => {
  it("vazio vira A definir; A definir já é um segmento da lista", () => {
    assert.equal(semSegmento(null), true);
    assert.equal(semSegmento("  "), true);
    assert.equal(semSegmento(SEGMENTO_A_DEFINIR), false);
    assert.ok(SEGMENTOS_SUGERIDOS.includes(SEGMENTO_A_DEFINIR));
  });
});
