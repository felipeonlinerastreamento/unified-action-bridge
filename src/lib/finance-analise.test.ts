import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import type { FinCategoria } from "./finance";
import {
  dreAnalitico, ehNaoOperacional, filtrarLancamentos, fimDoMes, margemPct, mesesDoPeriodo, normalizarMes,
  qualidadeDosDados, totaisPorCategoria, totaisAgrupados, centroDeCusto, type LancAnalise,
} from "./finance-analise";

const cats: FinCategoria[] = [
  { id: "r1", nome: "Receita de mensalidades", tipo: "receita", grupo_dre: "Receita bruta" },
  { id: "d1", nome: "Chips e telecom", tipo: "despesa", grupo_dre: "Custo dos serviços" },
  { id: "d2", nome: "Salário", tipo: "despesa", grupo_dre: "Outras despesas" },
  { id: "n1", nome: "Emprestimo Adquirido", tipo: "receita", grupo_dre: "Outras receitas" },
  { id: "n2", nome: "Retirada de Sócios", tipo: "despesa", grupo_dre: "Outras despesas" },
];
let seq = 0;
const L = (p: Partial<LancAnalise>): LancAnalise => ({ id: `l${++seq}`, tipo: "pagar", valor: 0, status: "pago", empresa_id: "or", origem: "manual", revisado: true, ...p });

describe("períodos", () => {
  it("normaliza AAAA-MM e AAAA-MM-DD", () => {
    assert.equal(normalizarMes("2026-03"), "2026-03-01");
    assert.equal(normalizarMes("2026-03-17"), "2026-03-01");
    assert.equal(normalizarMes("2026-13"), null);
    assert.equal(normalizarMes("março"), null);
  });
  it("padrão são os 12 meses até hoje", () => {
    const r = mesesDoPeriodo(null, null, "2026-12-10");
    assert.ok("meses" in r);
    assert.equal(r.meses.length, 12);
    assert.equal(r.meses[0], "2026-01-01");
    assert.equal(r.meses[11], "2026-12-01");
  });
  it("só o fim: 12 meses até ele; virada de ano", () => {
    const r = mesesDoPeriodo(null, "2026-02", "2026-12-10");
    assert.ok("meses" in r);
    assert.equal(r.meses[0], "2025-03-01");
  });
  it("recusa período invertido ou longo demais", () => {
    assert.ok("erro" in mesesDoPeriodo("2026-05", "2026-01"));
    assert.ok("erro" in mesesDoPeriodo("2020-01", "2026-01"));
  });
  it("fim do mês", () => {
    assert.equal(fimDoMes("2026-02-01"), "2026-02-28");
    assert.equal(fimDoMes("2024-02-01"), "2024-02-29");
    assert.equal(fimDoMes("2026-12-01"), "2026-12-31");
  });
});

describe("ehNaoOperacional", () => {
  it("reconhece empréstimo, aporte, aplicação, transferência e retirada de sócios", () => {
    for (const n of ["Emprestimo Adquirido", "Aporte Financeiro", "Aplicação Automática", "Resgate Aplicações Financeiras",
      "Transferências Entre OnlineR e OnlineT", "Retirada de Sócios", "Retirada", "Capital de Giro", "Devolução de Empréstimo"]) {
      assert.equal(ehNaoOperacional(n), true, n);
    }
  });
  it("custos da operação continuam operacionais", () => {
    for (const n of ["Salário", "Chips", "Pró-labore", "Instalação, Manutenção e Retirada", "Receita de mensalidades", null]) {
      assert.equal(ehNaoOperacional(n), false, String(n));
    }
  });
});

describe("dreAnalitico", () => {
  const lancs = [
    L({ tipo: "receber", categoria_id: "r1", valor: 10000, competencia: "2026-10-01" }),
    L({ tipo: "pagar", categoria_id: "d1", valor: 3000, competencia: "2026-10-01" }),
    L({ tipo: "pagar", categoria_id: "d2", valor: 5000, competencia: "2026-10-01" }),
    L({ tipo: "receber", categoria_id: "r1", valor: 9000, competencia: "2026-11-01" }),
    L({ tipo: "pagar", categoria_id: "d2", valor: 10000, competencia: "2026-11-01" }),
    L({ tipo: "receber", categoria_id: "n1", valor: 20000, competencia: "2026-11-01" }),
    L({ tipo: "pagar", categoria_id: "n2", valor: 4000, competencia: "2026-11-01" }),
    L({ tipo: "pagar", categoria_id: "d1", valor: 999, competencia: "2026-11-01", status: "cancelado" }),
  ];
  const r = dreAnalitico(lancs, cats, ["2026-10-01", "2026-11-01"], "competencia");
  it("resultado operacional sem empréstimos e retiradas", () => {
    assert.deepEqual(r.operacional.receitas_por_mes, [10000, 9000]);
    assert.deepEqual(r.operacional.despesas_por_mes, [8000, 10000]);
    assert.deepEqual(r.operacional.resultado_por_mes, [2000, -1000]);
    assert.equal(r.totais.resultado_operacional, 1000);
    assert.equal(r.totais.margem_operacional_pct, 5.3);
    assert.equal(r.totais.meses_com_prejuizo, 1);
    assert.equal(r.totais.resultado_medio_mensal, 500);
  });
  it("não operacionais aparecem à parte", () => {
    assert.equal(r.nao_operacional.entradas, 20000);
    assert.equal(r.nao_operacional.saidas, 4000);
    assert.equal(r.nao_operacional.resultado_apos_nao_operacional, 17000);
    assert.deepEqual(r.meses, ["2026-10", "2026-11"]);
  });
  it("regime caixa usa data e valor pagos e ignora abertos", () => {
    const c = dreAnalitico([
      L({ tipo: "receber", categoria_id: "r1", valor: 100, valor_pago: 95, data_pagamento: "2026-11-05", competencia: "2026-10-01" }),
      L({ tipo: "receber", categoria_id: "r1", valor: 100, status: "aberto", vencimento: "2026-11-10", competencia: "2026-11-01" }),
    ], cats, ["2026-10-01", "2026-11-01"], "caixa");
    assert.deepEqual(c.operacional.receitas_por_mes, [0, 95]);
  });
});

describe("margemPct", () => {
  it("sem receita não tem margem", () => {
    assert.equal(margemPct(-100, 0), null);
    assert.equal(margemPct(250, 1000), 25);
  });
});

describe("totaisPorCategoria", () => {
  it("soma por categoria com fatia do tipo, sem contar não operacionais na fatia", () => {
    const t = totaisPorCategoria([
      L({ tipo: "pagar", categoria_id: "d1", valor: 300, competencia: "2026-11-01" }),
      L({ tipo: "pagar", categoria_id: "d2", valor: 700, competencia: "2026-11-01" }),
      L({ tipo: "pagar", categoria_id: "n2", valor: 5000, competencia: "2026-11-01" }),
      L({ tipo: "pagar", valor: 50, competencia: "2026-12-01" }),
    ], cats, ["2026-11-01"], "competencia");
    assert.deepEqual(t.map((x) => [x.categoria, x.total, x.pct_do_tipo]), [
      ["Retirada de Sócios", 5000, 0],
      ["Salário", 700, 70],
      ["Chips e telecom", 300, 30],
    ]);
    assert.equal(t[0].nao_operacional, true);
  });
  it("lançamento sem categoria vira (sem categoria)", () => {
    const t = totaisPorCategoria([L({ tipo: "receber", valor: 10, competencia: "2026-11-01" })], cats, ["2026-11-01"], "competencia");
    assert.equal(t[0].categoria, "(sem categoria)");
    assert.equal(t[0].tipo, "receita");
  });
});

describe("qualidadeDosDados", () => {
  it("avisa quando há pouco dado e meses vazios", () => {
    const q = qualidadeDosDados([
      L({ tipo: "receber", categoria_id: "r1", valor: 1000, competencia: "2026-11-01", origem: "gsystem" }),
      L({ tipo: "pagar", valor: 500, competencia: "2026-11-01", empresa_id: null, revisado: false, origem: "drive" }),
    ], cats, ["2026-10-01", "2026-11-01"], "competencia");
    assert.equal(q.lancamentos_no_periodo, 2);
    assert.deepEqual(q.por_origem, { gsystem: 1, drive: 1 });
    assert.deepEqual(q.meses_sem_receita, ["2026-10-01"]);
    assert.equal(q.sem_categoria.qtd, 1);
    assert.equal(q.sem_empresa, 1);
    assert.equal(q.nao_revisados, 1);
    assert.ok(q.avisos.some((a) => a.includes("pouco dado")));
    assert.ok(q.avisos.some((a) => a.includes("sem categoria")));
  });
  it("avisa quando as despesas estão concentradas em Outras despesas", () => {
    const lancs = Array.from({ length: 40 }, () => L({ tipo: "pagar", categoria_id: "d2", valor: 100, competencia: "2026-11-01" }));
    lancs.push(L({ tipo: "receber", categoria_id: "r1", valor: 5000, competencia: "2026-11-01" }));
    const q = qualidadeDosDados(lancs, cats, ["2026-11-01"], "competencia");
    assert.ok(q.avisos.some((a) => a.includes("Outras despesas")));
    assert.ok(!q.avisos.some((a) => a.includes("pouco dado")));
  });
  it("sem lançamentos", () => {
    const q = qualidadeDosDados([], cats, ["2026-11-01"], "competencia");
    assert.equal(q.avisos[0], "Nenhum lançamento no período: não dá para analisar.");
  });
});

describe("filtrarLancamentos", () => {
  it("status vencido calculado e busca sem acento", () => {
    const lancs = [
      L({ status: "aberto", vencimento: "2026-11-01", contraparte: "Quantatec" }),
      L({ status: "aberto", vencimento: "2026-12-20", contraparte: "Claro" }),
      L({ status: "pago", vencimento: "2026-11-01", descricao: "Aluguel galpão" }),
    ];
    assert.equal(filtrarLancamentos(lancs, { status: "vencido" }, "2026-12-10").length, 1);
    assert.equal(filtrarLancamentos(lancs, { texto: "GALPAO" }, "2026-12-10")[0].descricao, "Aluguel galpão");
    assert.equal(filtrarLancamentos(lancs, {}, "2026-12-10").length, 3);
  });
});

describe("totaisAgrupados", () => {
  const lancs = [
    L({ tipo: "pagar", categoria_id: "d1", valor: 600, competencia: "2026-11-01", contraparte: "Quantatec", observacao: "Importado do Bom Controle · Conta: Itaú · Centro de custo: Operação" }),
    L({ tipo: "pagar", categoria_id: "d1", valor: 400, competencia: "2026-11-01", contraparte: "QUANTATEC ", observacao: "Importado do Bom Controle · Centro de custo: Operação" }),
    L({ tipo: "pagar", categoria_id: "d2", valor: 1000, competencia: "2026-11-01", contraparte: "Fulano" }),
    L({ tipo: "pagar", categoria_id: "n2", valor: 9000, competencia: "2026-11-01", contraparte: "Sócio" }),
  ];
  it("por fornecedor junta grafias e deixa fora os não operacionais", () => {
    const t = totaisAgrupados(lancs, cats, ["2026-11-01"], "competencia", "fornecedor");
    assert.deepEqual(t.map((x) => [x.chave, x.total, x.pct_do_tipo]), [["Quantatec", 1000, 50], ["Fulano", 1000, 50]]);
    assert.deepEqual(t[0].categorias, ["Chips e telecom"]);
  });
  it("por centro de custo lê a observação do Bom Controle", () => {
    const t = totaisAgrupados(lancs, cats, ["2026-11-01"], "competencia", "centro_de_custo");
    assert.deepEqual(t.map((x) => [x.chave, x.total]), [["Operação", 1000], ["(sem centro de custo)", 1000]]);
  });
  it("centroDeCusto", () => {
    assert.equal(centroDeCusto("Importado do Bom Controle · Centro de custo: Comercial"), "Comercial");
    assert.equal(centroDeCusto("Importado do Bom Controle"), null);
    assert.equal(centroDeCusto(null), null);
  });
});
