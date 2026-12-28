import { describe, expect, test } from "bun:test";
import {
  contarChecklists, custoIaUsd, erroFaixas, fecharMes, lerNumero, modeloBase, montarUso, usosDoMes, valorDoExcedente,
  type ConfigUso, type PrecosUso, type UsoIaCliente, type UsoMensal,
} from "./uso-robo";

const SEM_PRECO: ConfigUso = { precoPlaca: null, usosPlaca: null, faixas: [], inicioMes: null, itensChecklistCurto: 15, usosChecklistLongo: 4, precoMensagem: 0.035, mensagensGratis: 1000 };
// Valores inventados, só para a conta.
const REGRA: ConfigUso = { ...SEM_PRECO, precoPlaca: 10, usosPlaca: 4, faixas: [{ ate: null, preco: 1 }, { ate: 100, preco: 3 }, { ate: 300, preco: 2 }] };
const precos: PrecosUso = { cotacao: 5, modelos: {}, transcricaoUsdHora: null };
const mensal = (p: Partial<UsoMensal>): UsoMensal => ({
  mes: "2026-12", cliente_id: "a", cliente: "Cliente A", ativo: true, placas: 10, conversas: 0, conversas_sem_resposta: 0, checklists: {},
  mensagens_servico: 0, mensagens_modelo: 0, mensagens_informadas: 0, mensagens_cobraveis: 0, primeiro_dia: null, atualizado_em: null, ...p,
});
const ia = (p: Partial<UsoIaCliente>): UsoIaCliente => ({
  mes: "2026-12", cliente_id: "a", recurso: "conversa", modelo: "claude-haiku-5-5", longo: false, chamadas: 1, entrada: 0, saida: 0,
  cache_leitura: 0, cache_gravacao: 0, audio_segundos: 0, medido_desde: "2026-12-10T12:00:00Z", ...p,
});

describe("contagem de usos", () => {
  test("conversa e checklist curto valem 1; checklist longo vale 4; sem resposta não conta", () => {
    expect(contarChecklists({ "11": 3, "15": 1, "74": 2 }, 15)).toEqual({ curtos: 4, longos: 2 });
    expect(usosDoMes(mensal({ conversas: 5, conversas_sem_resposta: 9, checklists: { "11": 3, "74": 2 } }), REGRA)).toBe(16);
  });
});

describe("excedente e saldo", () => {
  test("cada uso paga o preço da faixa em que cai", () => {
    expect(valorDoExcedente(0, [])).toBe(0);
    expect(valorDoExcedente(100, REGRA.faixas)).toBe(300);
    expect(valorDoExcedente(101, REGRA.faixas)).toBe(302);
    expect(valorDoExcedente(500, REGRA.faixas)).toBe(300 + 400 + 200);
    // Comprar mais nunca fica mais barato no total.
    expect(valorDoExcedente(301, REGRA.faixas)!).toBeGreaterThan(valorDoExcedente(300, REGRA.faixas)!);
  });
  test("sem faixas, ou com faixas erradas, não inventa valor", () => {
    expect(valorDoExcedente(10, [])).toBeNull();
    expect(erroFaixas([{ ate: 500, preco: 1 }])).toContain("sem limite");
    expect(erroFaixas([{ ate: 5, preco: 1 }, { ate: 5, preco: 2 }, { ate: null, preco: 1 }])).toContain("mesmo limite");
    expect(erroFaixas(REGRA.faixas)).toBeNull();
  });
  test("gasta primeiro a sobra; a sobra vale um mês só", () => {
    expect(fecharMes(30, 40, 20)).toEqual({ excedente: 0, sobra: 30 });
    expect(fecharMes(70, 40, 20)).toEqual({ excedente: 10, sobra: 0 });
    // Saldo não usado não acumula: a sobra nunca passa do pacote do mês.
    expect(fecharMes(0, 40, 40).sobra).toBe(40);
  });
});

describe("custo da IA", () => {
  test("cache, pedido longo e data no nome do modelo", () => {
    expect(modeloBase("claude-haiku-5-5-20261001")).toBe("claude-haiku-5-5");
    // Haiku 5.5: 0,10 entrada; 0,125 gravação; 0,01 leitura; 0,50 saída por milhão.
    expect(custoIaUsd(ia({ modelo: "claude-haiku-5-5-20261001", entrada: 1e6, cache_gravacao: 1e6, cache_leitura: 1e6, saida: 1e6 }), precos)).toBeCloseTo(0.735, 6);
    expect(custoIaUsd(ia({ entrada: 1e6, longo: true }), precos)).toBeCloseTo(0.5, 6);
    expect(custoIaUsd(ia({ modelo: "claude-sonnet-5-5", cache_leitura: 1e6, longo: true }), precos)).toBeCloseTo(0.1, 6);
  });
  test("modelo ou transcrição sem preço fica fora da soma e é avisado", () => {
    const r = montarUso("2026-12", [mensal({})], [ia({ modelo: "outro", entrada: 10 }), ia({ modelo: "whisper", audio_segundos: 60 })], SEM_PRECO, {}, precos);
    expect(r.semPreco).toEqual(["outro", "transcrição de áudio"]);
    expect(custoIaUsd(ia({ modelo: "whisper", audio_segundos: 1800 }), { ...precos, transcricaoUsdHora: 0.04 })).toBeCloseTo(0.02, 6);
  });
});

describe("relatório por cliente", () => {
  test("sem preço definido: mostra uso e custo, sem cobrança", () => {
    const [l] = montarUso("2026-12", [mensal({ conversas: 12 })], [], SEM_PRECO, {}, precos).linhas;
    expect(l).toMatchObject({ usos: 12, incluidos: null, excedente: null, cobranca: null, margem: null, custoIa: null });
  });
  test("pouco uso paga só a mensalidade, pelas placas contratadas", () => {
    const [l] = montarUso("2026-12", [mensal({ conversas: 30, placas: 200 })], [ia({ saida: 2e6 })], REGRA, { a: { placas: 50, tetoExcedente: null } }, precos).linhas;
    expect(l).toMatchObject({ placas: 50, incluidos: 200, excedente: 0, sobra: 170, mensalidade: 500, cobranca: 500, custoIa: 5, margem: 495 });
  });
  test("teto do cliente limita o excedente", () => {
    const linhas = [mensal({ conversas: 140, placas: 10 })];
    expect(montarUso("2026-12", linhas, [], REGRA, {}, precos).linhas[0]).toMatchObject({ excedente: 100, valorExcedente: 300, tetoAplicado: false, cobranca: 400 });
    expect(montarUso("2026-12", linhas, [], REGRA, { a: { placas: null, tetoExcedente: 50 } }, precos).linhas[0]).toMatchObject({ valorExcedente: 50, tetoAplicado: true, cobranca: 150 });
  });
  test("a sobra só passa de mês a partir do início do plano", () => {
    const linhas = [mensal({ mes: "2026-10", placas: null }), mensal({ mes: "2026-11", conversas: 10, placas: null }), mensal({ conversas: 70, placas: 10 })];
    expect(montarUso("2026-12", linhas, [], REGRA, {}, precos).linhas[0]).toMatchObject({ saldoAnterior: 0, excedente: 30 });
    expect(montarUso("2026-12", linhas, [], { ...REGRA, inicioMes: "2026-11" }, {}, precos).linhas[0]).toMatchObject({ saldoAnterior: 30, excedente: 0, sobra: 0 });
    expect(montarUso("2026-11", linhas, [], { ...REGRA, inicioMes: "2026-12" }, {}, precos).linhas[0]).toMatchObject({ incluidos: null, cobranca: null });
  });
  test("mensagens grátis são divididas; vale o que a Meta informou", () => {
    const r = montarUso("2026-12", [
      mensal({ mensagens_servico: 1500 }),
      mensal({ cliente_id: "b", cliente: "B", mensagens_servico: 400, mensagens_modelo: 100 }),
      mensal({ cliente_id: "c", cliente: "C", mensagens_servico: 300, mensagens_informadas: 300 }),
    ], [], SEM_PRECO, {}, precos);
    const custo = Object.fromEntries(r.linhas.map((l) => [l.clienteId!, l.custoWhatsapp]));
    // 2.000 cobráveis, 1.000 grátis: metade de cada um × 0,035.
    expect(custo).toEqual({ a: 26.25, b: 8.75, c: 0 });
  });
  test("uso sem cliente aparece à parte e nunca é cobrado", () => {
    const l = montarUso("2026-12", [mensal({ cliente_id: null, cliente: null, ativo: null, placas: null, mensagens_servico: 3 })], [ia({ cliente_id: null, saida: 1e6 })], REGRA, {}, precos).linhas;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ cliente: "Sem cliente identificado", cobranca: null, custoIa: 2.5 });
  });
  test("mês anterior à medição da IA não vira custo zero", () => {
    expect(montarUso("2026-11", [mensal({ mes: "2026-11" })], [ia({})], SEM_PRECO, {}, precos).linhas[0].custoIa).toBeNull();
  });
});

test("número digitado em português", () => {
  expect([lerNumero("9,90"), lerNumero("1.234,5"), lerNumero("9.9"), lerNumero(" ")]).toEqual([9.9, 1234.5, 9.9, null]);
  expect(lerNumero("abc")).toBeNaN();
});
