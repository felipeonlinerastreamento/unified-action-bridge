import { describe, expect, test } from "bun:test";
import {
  conferirItens, lerBaseCustos, lerFaixa, lerItensMatriz, lerItensTexto, lerParametros, pendenciasDoFornecedor, periodoDaCompetencia,
  planoTarifas, resumirConferencia, sugerirColunas, tarifasVigentes, valorProrata, type Cadastro, type Tarifa,
} from "./finance-auditoria";

const tarifa = (servico: string, min: number, max = min, ini: string | null = "2026-01-01", fim: string | null = null): Tarifa => ({ servico, valor_min: min, valor_max: max, vigencia_inicio: ini, vigencia_fim: fim });

describe("pendências", () => {
  const f = (auditoria: any, extra = {}) => ({ id: "1", nome: "X", documento: "1", dia_vencimento: 10, ...extra, auditoria: lerParametros(auditoria) });
  test("fornecedor vazio lista tudo o que falta", () => {
    const c = pendenciasDoFornecedor(f({}, { documento: null, dia_vencimento: null }), [], null, "2026-11").map((p) => p.chave);
    expect(c).toEqual(["documento", "vencimento", "ciclo", "preco", "alvo", "identificador", "prorata", "ativacao", "cancelamento", "itens"]);
  });
  test("sem pro-rata não pergunta ativação; 'não se aplica' some; medição do mês cobra o fornecedor", () => {
    const a = { tipo: "plataforma", alvo: "P", identificador: "serie", ciclo_inicio: 1, ciclo_fim: 30, prorata: "sem_prorata", manda_itens: true, dispensados: ["vigencia"] };
    const p = pendenciasDoFornecedor(f(a), [tarifa("A", 1, 1, null)], "2026-10-01", "2026-11");
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ chave: "medicao-2026-11", quem: "Fornecedor" });
    expect(pendenciasDoFornecedor(f(a), [tarifa("A", 1)], "2026-11-01", "2026-11")).toHaveLength(0);
  });
  test("false é resposta, não pendência", () => {
    expect(pendenciasDoFornecedor(f({ tipo: "chip", alvo: "C", identificador: "iccid", ciclo_inicio: 1, ciclo_fim: 30, prorata: "mes_30", ativacao_cobra: false, cancelamento_cobra: false, manda_itens: true }), [tarifa("A", 1)], "2026-11-01", "2026-11")).toHaveLength(0);
  });
});

describe("período e pro-rata", () => {
  test("ciclos", () => {
    expect(periodoDaCompetencia("2026-11", 18, 17)).toEqual({ de: "2026-10-18", ate: "2026-11-17", presumido: false });
    expect(periodoDaCompetencia("2026-02", 1, 30)).toEqual({ de: "2026-02-01", ate: "2026-02-28", presumido: false });
    expect(periodoDaCompetencia("2026-01", 24, 24)).toEqual({ de: "2025-12-24", ate: "2026-01-24", presumido: false });
    expect(periodoDaCompetencia("2026-12", null, null)).toEqual({ de: "2026-12-01", ate: "2026-12-31", presumido: true });
  });
  test("três metodologias e nenhuma presumida", () => {
    const p = { de: "2026-10-18", ate: "2026-11-17" };
    expect(valorProrata(30, 15, "mes_30", p)).toBe(15);
    expect(valorProrata(30, 15, "dias_mes", { de: "2026-12-01", ate: "2026-12-31" })).toBe(14.52);
    expect(valorProrata(31, 15, "ciclo", p)).toBe(15);
    expect(valorProrata(30, 31, "mes_30", p)).toBe(30);
    expect(valorProrata(30, 15, null, p)).toBeNull();
  });
  test("vigência", () => {
    const ts = [tarifa("A", 8, 8, "2026-01-01", "2026-06-30"), tarifa("A", 9, 9, "2026-07-01")];
    expect(tarifasVigentes(ts, "2026-05-01", "2026-05-31").map((t) => t.valor_min)).toEqual([8]);
    expect(tarifasVigentes(ts, "2026-08-01", "2026-08-31").map((t) => t.valor_min)).toEqual([9]);
  });
});

describe("base de custos", () => {
  test("faixas em texto", () => {
    expect(lerFaixa("R$ 11 a R$ 12,40")).toMatchObject({ min: 11, max: 12.4 });
    expect(lerFaixa("R$ 2,5 R$ 3 e R$ 9")).toMatchObject({ min: 2.5, max: 9 });
    expect(lerFaixa("R$ 1.234,50")).toMatchObject({ min: 1234.5, max: 1234.5 });
    expect(lerFaixa("")).toBeNull();
  });
  test("lê as duas abas e deixa vazio o que não veio", () => {
    const b = lerBaseCustos([
      { nome: "Equipamentos", matriz: [["Tabela"], [], ["Empresa", "\n\nVeículo Ativo", "Mapa", null, "Período Inicial", "Período Final", "Vencimento Fatura"], ["Alfa", 1.5, "R$ 2 a R$ 3", null, 18, 17, 25], ["Beta", null, null, null, null, null, null]] },
      { nome: "Chips", matriz: [["Empresa", "10MB", "Dia Inicial", "Dia Final", "Vencimento Fatura"], ["Gama", 6, 24, 23, 25]] },
    ]);
    expect(b[0]).toEqual({ nome: "Alfa", tipo: "plataforma", ciclo_inicio: 18, ciclo_fim: 17, dia_vencimento: 25, tarifas: [{ servico: "Veículo Ativo", min: 1.5, max: 1.5, observacao: null }, { servico: "Mapa", min: 2, max: 3, observacao: "R$ 2 a R$ 3" }] });
    expect(b[1]).toMatchObject({ nome: "Beta", ciclo_inicio: null, dia_vencimento: null, tarifas: [] });
    expect(b[2]).toMatchObject({ nome: "Gama", tipo: "chip", ciclo_inicio: 24 });
  });
  test("reimportar só mexe no que mudou", () => {
    const p = planoTarifas([tarifa("Mapa", 2), tarifa("Tag", 3)], [{ servico: "mapa", min: 2, max: 2, observacao: null }, { servico: "Tag", min: 4, max: 4, observacao: null }, { servico: "Novo", min: 1, max: 1, observacao: null }]);
    expect(p.novas.map((n) => n.servico)).toEqual(["Novo"]);
    expect(p.alteradas).toHaveLength(1);
  });
});

describe("medição", () => {
  test("planilha: sugere colunas e pula o total", () => {
    const m = [["Fatura nov"], ["Nº SÉRIE", "PRODUTO", "Valor chip", "Mensalidade"], ["50101", "CARGO", "R$ 10,00", "R$ 30,50"], [50202, "FROTA", 0, 12.4], ["Total", null, null, 42.9]];
    const s = sugerirColunas(m)!;
    expect(s).toMatchObject({ cabecalho: 1, identificador: 0, valor: 3, servico: 1 });
    expect(lerItensMatriz(m, s)).toEqual({ itens: [{ identificador: "50101", servico: "CARGO", valor: 30.5, dias: null }, { identificador: "50202", servico: "FROTA", valor: 12.4, dias: null }], ignoradas: 1 });
  });
  test("texto do PDF: usa o último valor e conta as linhas que não leu", () => {
    const r = lerItensTexto("  50101   CARGO   R$ 10,00   R$ 20,50   R$ 30,50   XXX01\nR$ 0,00 DE PRODUTOS R$ 12,50\nVencimento 28/12");
    expect(r.itens).toEqual([{ identificador: "50101", servico: "CARGO", valor: 30.5, dias: null }]);
    expect(r.ignoradas).toBe(1);
  });
});

describe("conferência", () => {
  const cad = (chave: string, ids: string[], alvo: string, status = "Vinculado"): Cadastro => ({ chave, identificadores: ids, alvo, status, cliente: "C", modelo: "M" });
  const cadastro = [cad("1", ["00050101", "50101"], "Alfa"), cad("2", ["50202"], "Alfa", "Disponível"), cad("3", ["11111-222333444-5"], "Beta"), cad("4", ["99999"], "Alfa"), cad("5", ["77777"], "Alfa")];
  const parametros = lerParametros({ tipo: "plataforma", alvo: "alfa", identificador: "serie" });
  const periodo = { de: "2026-11-01", ate: "2026-11-30" };
  const item = (identificador: string, valor = 15, servico: string | null = "Frota", dias: number | null = null) => ({ identificador, valor, servico, dias });
  test("classifica cada caso e separa o não cobrado", () => {
    const r = conferirItens({ itens: [item("50101"), item("050101"), item("50202"), item("222333444"), item("12345"), item("99999", 20)], cadastro, parametros, tarifas: [tarifa("Frota", 12, 16)], periodo });
    expect(r.map((i) => i.resultado)).toEqual(["ok", "duplicado", "nao_ativo", "outra_plataforma", "sem_cadastro", "acima_tarifa", "nao_cobrado"]);
    const s = resumirConferencia(r, 100);
    expect(s).toMatchObject({ cobrados: 6, valor_itens: 95, conferido: 1, a_conferir: 5, valor_a_conferir: 80, nao_cobrados: 1, diferenca_nota: 5 });
  });
  test("item ativo em parte do período é cobrável", () => {
    const r = conferirItens({ itens: [item("50202")], cadastro: [cad("2", ["50202"], "Alfa", "Disponível"), cad("2", ["50202"], "Alfa", "Vinculado")], parametros, tarifas: [], periodo });
    expect(r.map((i) => i.resultado)).toEqual(["ok"]);
  });
  test("pro-rata certo passa; sem regra fica como abaixo do preço, com o motivo", () => {
    const base = { itens: [item("50101", 7.5, "Frota", 15)], cadastro: [cadastro[0]], tarifas: [tarifa("Frota", 15)], periodo };
    expect(conferirItens({ ...base, parametros: { ...parametros, prorata: "mes_30" } })[0].resultado).toBe("ok");
    expect(conferirItens({ ...base, parametros })[0]).toMatchObject({ resultado: "abaixo_tarifa" });
  });
  test("sem nome no GSystem ou por placa não acusa erro", () => {
    expect(conferirItens({ itens: [item("ABC1D23")], cadastro, parametros: lerParametros({ identificador: "placa", alvo: "Alfa", tipo: "plataforma" }), tarifas: [], periodo })[0].resultado).toBe("nao_verificado");
    expect(conferirItens({ itens: [item("50101")], cadastro, parametros: lerParametros({}), tarifas: [], periodo })).toHaveLength(1);
  });
  test("chip cancelado não é ativo; bloqueado continua cobrável", () => {
    const p = lerParametros({ tipo: "chip", alvo: "Gama", identificador: "iccid" });
    const r = conferirItens({ itens: [item("8955", 5), item("8956", 5)], cadastro: [cad("a", ["8955"], "Gama", "Cancelado"), cad("b", ["8956"], "Gama", "Bloqueado")], parametros: p, tarifas: [], periodo });
    expect(r.map((i) => i.resultado)).toEqual(["nao_ativo", "ok"]);
  });
});
