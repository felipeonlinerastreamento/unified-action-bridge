import { describe, expect, test } from "bun:test";
import {
  avisoPendente,
  custoTokensUsd,
  inicioDoMesIso,
  lancamentoCasa,
  mesDe,
  minutosEstimadosAudio,
  precificarUso,
  projecaoDoMes,
  situacaoLimite,
  somarUsd,
  tendencia,
  ultimosMeses,
  valoresDoItem,
  type ItemCusto,
} from "./custos-sistema";

describe("preço da IA", () => {
  test("Haiku 5.5 e Sonnet 5.5 pela tabela padrão", () => {
    expect(custoTokensUsd("claude-haiku-5-5", 1_000_000, 1_000_000)).toBeCloseTo(0.6, 6);
    expect(custoTokensUsd("claude-sonnet-5-5", 1_000_000, 100_000)).toBeCloseTo(3, 6);
  });
  test("preço configurado vence o padrão", () => {
    expect(custoTokensUsd("claude-haiku-5-5", 1_000_000, 0, { "claude-haiku-5-5": { entrada: 1, saida: 5 } })).toBeCloseTo(1, 6);
  });
  test("modelo sem preço fica de fora da soma e é listado", () => {
    const linhas = precificarUso([
      { mes: "2026-12", feature: "chat", model: "claude-haiku-5-5", chamadas: 1, entrada: 1_000_000, saida: 0 },
      { mes: "2026-12", feature: "chat", model: "google/gemini-3-flash-preview", chamadas: 1, entrada: 500, saida: 10 },
    ]);
    const s = somarUsd(linhas);
    expect(s.usd).toBeCloseTo(0.1, 6);
    expect(s.semPreco).toEqual(["google/gemini-3-flash-preview"]);
  });
});

describe("meses no fuso de Brasília", () => {
  test("01/12 às 01h UTC ainda é novembro em Brasília", () => {
    expect(mesDe("2026-12-01T01:00:00Z")).toBe("2026-11");
    expect(mesDe("2026-12-01T03:00:00Z")).toBe("2026-12");
  });
  test("início do mês às 03h UTC", () => {
    expect(inicioDoMesIso("2026-12")).toBe("2026-12-01T03:00:00.000Z");
  });
  test("últimos meses virando o ano", () => {
    expect(ultimosMeses(3, new Date("2027-01-10T12:00:00Z"))).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});

describe("projeção e tendência", () => {
  test("metade do mês dobra o gasto", () => {
    // 31 dias em dezembro; 15,5 dias corridos
    const agora = new Date("2026-12-16T15:00:00Z");
    expect(projecaoDoMes(10, agora)).toBeCloseTo(20, 0);
  });
  test("variação contra a média dos meses anteriores com gasto", () => {
    expect(tendencia(30, [0, 10, 20])).toEqual({ mediaAnterior: 15, variacaoPct: 100 });
    expect(tendencia(30, [0, 0])).toEqual({ mediaAnterior: null, variacaoPct: null });
  });
});

describe("limite de IA", () => {
  const cfg = { limiteUsd: 100, avisoPct: 80, acao: "avisar" as const };
  test("sem limite não bloqueia", () => {
    expect(situacaoLimite(500, { ...cfg, limiteUsd: null })).toEqual({ nivel: "sem_limite", pct: null, bloqueia: false });
  });
  test("aviso a partir do percentual", () => {
    expect(situacaoLimite(79, cfg).nivel).toBe("ok");
    expect(situacaoLimite(80, cfg).nivel).toBe("aviso");
  });
  test("no limite só bloqueia quando a ação é pausar", () => {
    expect(situacaoLimite(100, cfg).bloqueia).toBe(false);
    expect(situacaoLimite(100, { ...cfg, acao: "pausar" }).bloqueia).toBe(true);
  });
  test("cada aviso vai uma vez por mês", () => {
    const aviso = situacaoLimite(85, cfg);
    const limite = situacaoLimite(120, cfg);
    expect(avisoPendente(aviso, "2026-12", {})).toBe("aviso");
    expect(avisoPendente(aviso, "2026-12", { "2026-12": { aviso: "x" } })).toBeNull();
    expect(avisoPendente(limite, "2026-12", { "2026-12": { aviso: "x" } })).toBe("limite");
    expect(avisoPendente(limite, "2026-12", { "2026-11": { limite: "x" } })).toBe("limite");
    expect(avisoPendente(aviso, "2026-12", { "2026-12": { limite: "x" } })).toBeNull();
  });
});

describe("integrações", () => {
  test("busca no Financeiro por nome, sem acento e com mais de um termo", () => {
    expect(lancamentoCasa({ contraparte: "G-System Desenvolvimento De Software Ltda", descricao: null }, "g-system")).toBe(true);
    expect(lancamentoCasa({ contraparte: "G-Chat Desenvolvimento De Software Ltda", descricao: null }, "g-system")).toBe(false);
    expect(lancamentoCasa({ contraparte: "1NCE TELECOMUNICACOES LTDA", descricao: null }, "1nce")).toBe(true);
    expect(lancamentoCasa({ contraparte: "Fly", descricao: "Assinatura Fly.io" }, "fly.io;flyio")).toBe(true);
    expect(lancamentoCasa({ contraparte: "Qualquer", descricao: null }, "")).toBe(false);
  });

  const base: ItemCusto = { id: "1", nome: "X", categoria: "c", origem: "manual", valor_mensal: 100, moeda: "BRL", busca_financeiro: null, ativo: true };
  test("manual em dólar converte pela cotação", () => {
    const v = valoresDoItem({ ...base, moeda: "USD", valor_mensal: 10 }, ["2026-12"], 5.5, [], {});
    expect(v["2026-12"]).toEqual({ valor: 55, origem: "informado" });
  });
  test("financeiro usa o lançamento do mês e cai no valor informado sem lançamento", () => {
    const item = { ...base, origem: "financeiro" as const, busca_financeiro: "1nce", valor_mensal: 400 };
    const lanc = [
      { contraparte: "1NCE TELECOMUNICACOES LTDA", descricao: null, valor: 480, mes: "2026-11" },
      { contraparte: "1NCE TELECOMUNICACOES LTDA", descricao: null, valor: 20, mes: "2026-11" },
      { contraparte: "Outro", descricao: null, valor: 999, mes: "2026-11" },
    ];
    const v = valoresDoItem(item, ["2026-11", "2026-12"], 5, lanc, {});
    expect(v["2026-11"]).toEqual({ valor: 500, origem: "financeiro" });
    expect(v["2026-12"]).toEqual({ valor: 400, origem: "informado" });
  });
  test("ia usa o dólar medido", () => {
    const v = valoresDoItem({ ...base, origem: "ia", valor_mensal: null }, ["2026-12"], 5, [], { "2026-12": 2 });
    expect(v["2026-12"]).toEqual({ valor: 10, origem: "medido" });
  });
  test("sem valor nenhum fica marcado", () => {
    expect(valoresDoItem({ ...base, valor_mensal: null }, ["2026-12"], 5, [], {})["2026-12"].origem).toBe("sem_valor");
  });
  test("minutos de áudio estimados pelo tamanho", () => {
    expect(minutosEstimadosAudio(120_000, "audio/ogg")).toBeCloseTo(1, 6);
    expect(minutosEstimadosAudio(960_000, "audio/mpeg")).toBeCloseTo(1, 6);
  });
});
