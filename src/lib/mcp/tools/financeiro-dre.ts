import { defineTool } from "@lovable.dev/mcp-js";
import { financeClient, fail, ok } from "./financeiro-shared";
import { dreAnalitico, mesesDoPeriodo, qualidadeDosDados } from "@/lib/finance-analise";
import {
  carregarCategorias, carregarLancamentos, intervaloDosMeses, resolverEmpresa,
} from "./financeiro-leitura";
import { empresaSchema, mesSchema, regimeSchema } from "./financeiro-schemas";

export default defineTool({
  name: "financeiro_dre",
  title: "Financeiro: DRE do período",
  description:
    "DRE mês a mês do período (padrão: últimos 12 meses), por empresa ou de todas, em competência ou caixa. " +
    "Separa o resultado operacional dos movimentos não operacionais (empréstimos, aportes, aplicações, transferências entre empresas, retirada de sócios) " +
    "e traz margem, meses com prejuízo e um bloco de qualidade dos dados com avisos (pouco lançamento, meses vazios, falta de categoria). " +
    "Leia os avisos antes de concluir se a operação é rentável. Só leitura.",
  inputSchema: {
    de: mesSchema.optional().describe("Primeiro mês (AAAA-MM). Padrão: 11 meses antes do fim."),
    ate: mesSchema.optional().describe("Último mês (AAAA-MM). Padrão: mês atual."),
    empresa: empresaSchema,
    regime: regimeSchema,
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await financeClient(ctx);
    if ("error" in c) return fail(c.error);
    const sb = c.supabase;
    const periodo = mesesDoPeriodo(input.de, input.ate);
    if ("erro" in periodo) return fail(periodo.erro);
    const regime = input.regime ?? "competencia";
    const emp = await resolverEmpresa(sb, input.empresa);
    if ("error" in emp) return fail(emp.error);
    const cats = await carregarCategorias(sb);
    if ("error" in cats) return fail(cats.error);
    const { de, ate } = intervaloDosMeses(periodo.meses);
    const lidos = await carregarLancamentos(sb, { de, ate, campo: regime === "caixa" ? "caixa" : "competencia", empresa: emp.filtro });
    if ("error" in lidos) return fail(lidos.error);

    const dre = dreAnalitico(lidos.lancamentos, cats.categorias, periodo.meses, regime);
    const qualidade = qualidadeDosDados(lidos.lancamentos, cats.categorias, periodo.meses, regime);
    if (lidos.truncado) qualidade.avisos.unshift("A consulta passou do limite de linhas; os números estão incompletos. Use um período menor.");
    return ok({ empresa: emp.rotulo, ...dre, qualidade });
  },
});
