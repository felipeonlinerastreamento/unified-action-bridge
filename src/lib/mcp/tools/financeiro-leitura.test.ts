import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { acharCategoria, carregarLancamentos, intervaloDosMeses, resolverEmpresa } from "./financeiro-leitura";

/** Cliente falso: grava as chamadas do construtor de consultas e devolve páginas de linhas. */
function fakeSb(paginas: Record<string, any[][]>, empresas: any[] = []) {
  const chamadas: any[][] = [];
  const sb = {
    from(tabela: string) {
      const reg: any[] = [["from", tabela]];
      chamadas.push(reg);
      let pagina = 0;
      const q: any = new Proxy({}, {
        get(_t, metodo: string) {
          if (metodo === "then") {
            const data = tabela === "fin_empresas" ? empresas : null;
            return (res: any) => res({ data, error: null });
          }
          return (...args: any[]) => {
            reg.push([metodo, ...args]);
            if (metodo === "range") {
              pagina = Math.floor(args[0] / 1000);
              const data = (paginas[tabela] ?? [])[pagina] ?? [];
              return Promise.resolve({ data, error: null });
            }
            return q;
          };
        },
      });
      return q;
    },
  };
  return { sb, chamadas };
}

const linhas = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, tipo: "pagar", valor: 1, status: "pago" }));

describe("carregarLancamentos", () => {
  it("pagina de 1000 em 1000 até a última página", async () => {
    const { sb, chamadas } = fakeSb({ fin_lancamentos: [linhas(1000), linhas(1000), linhas(3)] });
    const r = await carregarLancamentos(sb, { de: "2026-01-01", ate: "2026-12-31", campo: "competencia" });
    assert.ok("lancamentos" in r);
    assert.equal(r.lancamentos.length, 2003);
    assert.equal(r.truncado, false);
    assert.equal(chamadas.length, 3);
  });
  it("competência filtra a coluna e a empresa no banco", async () => {
    const { sb, chamadas } = fakeSb({ fin_lancamentos: [linhas(2)] });
    await carregarLancamentos(sb, { de: "2026-01-01", ate: "2026-03-31", campo: "competencia", tipo: "pagar", empresa: { id: "e1" }, categoriaId: "c1" });
    const c = chamadas[0];
    assert.deepEqual(c.find((x) => x[0] === "gte"), ["gte", "competencia", "2026-01-01"]);
    assert.deepEqual(c.find((x) => x[0] === "lte"), ["lte", "competencia", "2026-03-31"]);
    assert.ok(c.some((x) => x[0] === "eq" && x[1] === "tipo" && x[2] === "pagar"));
    assert.ok(c.some((x) => x[0] === "eq" && x[1] === "empresa_id" && x[2] === "e1"));
    assert.ok(c.some((x) => x[0] === "eq" && x[1] === "categoria_id" && x[2] === "c1"));
  });
  it("caixa: só pagos, pela data de pagamento (ou vencimento)", async () => {
    const { sb, chamadas } = fakeSb({ fin_lancamentos: [linhas(1)] });
    await carregarLancamentos(sb, { de: "2026-01-01", ate: "2026-01-31", campo: "caixa", empresa: "sem" });
    const c = chamadas[0];
    assert.ok(c.some((x) => x[0] === "eq" && x[1] === "status" && x[2] === "pago"));
    assert.ok(c.some((x) => x[0] === "or" && String(x[1]).includes("data_pagamento.is.null")));
    assert.ok(c.some((x) => x[0] === "is" && x[1] === "empresa_id" && x[2] === null));
  });
  it("pagamento usa a coluna data_pagamento", async () => {
    const { sb, chamadas } = fakeSb({ fin_lancamentos: [linhas(1)] });
    await carregarLancamentos(sb, { de: "2026-01-01", ate: "2026-01-31", campo: "pagamento" });
    assert.deepEqual(chamadas[0].find((x) => x[0] === "gte"), ["gte", "data_pagamento", "2026-01-01"]);
  });
});

describe("resolverEmpresa", () => {
  const emps = [{ id: "e1", codigo: "OR", nome: "Online Rastreamento Ltda" }, { id: "e2", codigo: "OT", nome: "OT" }];
  it("vazio = todas; SEM = sem empresa; código vira id", async () => {
    const { sb } = fakeSb({}, emps);
    assert.deepEqual(await resolverEmpresa(sb, null), { filtro: null, rotulo: "Todas as empresas" });
    assert.equal(((await resolverEmpresa(sb, "sem")) as any).filtro, "sem");
    assert.deepEqual(((await resolverEmpresa(sb, "or")) as any).filtro, { id: "e1" });
  });
  it("código desconhecido lista os válidos", async () => {
    const { sb } = fakeSb({}, emps);
    const r = await resolverEmpresa(sb, "SI");
    assert.ok("error" in r && r.error.includes("OR, OT"));
  });
});

describe("acharCategoria e intervalo", () => {
  const cats = [
    { id: "1", nome: "Chips", tipo: "despesa" as const, grupo_dre: "Outras despesas" },
    { id: "2", nome: "Chips e telecom", tipo: "despesa" as const, grupo_dre: "Custo dos serviços" },
    { id: "3", nome: "Plataforma de Rastreamento", tipo: "despesa" as const, grupo_dre: "Outras despesas" },
  ];
  it("acha pelo nome exato, sem acento/maiúscula, e sugere parecidas", () => {
    assert.equal((acharCategoria(cats, "chips") as any).categoria.id, "1");
    assert.equal((acharCategoria(cats, "PLATAFORMA DE RASTREAMENTO") as any).categoria.id, "3");
    const r = acharCategoria(cats, "plataforma");
    assert.ok("error" in r && r.error.includes("Plataforma de Rastreamento"));
  });
  it("intervalo cobre do 1º dia ao último dia", () => {
    assert.deepEqual(intervaloDosMeses(["2026-01-01", "2026-02-01"]), { de: "2026-01-01", ate: "2026-02-28" });
  });
});
