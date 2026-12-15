import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { financeClient, fail, ok } from "./financeiro-shared";
import { mesesDoPeriodo, qualidadeDosDados, totaisAgrupados, totaisPorCategoria } from "@/lib/finance-analise";
import {
  acharCategoria, carregarCategorias, carregarLancamentos, intervaloDosMeses, resolverEmpresa,
} from "./financeiro-leitura";
import { empresaSchema, mesSchema, regimeSchema } from "./financeiro-schemas";

export default defineTool({
  name: "financeiro_totais",
  title: "Financeiro: totais por categoria, fornecedor ou centro de custo",
  description:
    "Soma do período agrupada por categoria (padrão), por fornecedor/cliente ou por centro de custo (o do Bom Controle), com quantidade, " +
    "fatia no total do tipo e, por categoria, o grupo do DRE e se é movimento não operacional. Dá para limitar a algumas categorias, " +
    "ex.: categorias ['Chips', 'Chips e telecom'] agrupado por fornecedor mostra quanto se paga a cada operadora. " +
    "Use quando o DRE mostra muito em 'Outras despesas'. Só leitura.",
  inputSchema: {
    de: mesSchema.optional().describe("Primeiro mês (AAAA-MM). Padrão: 11 meses antes do fim."),
    ate: mesSchema.optional().describe("Último mês (AAAA-MM). Padrão: mês atual."),
    empresa: empresaSchema,
    regime: regimeSchema,
    agrupar_por: z.enum(["categoria", "fornecedor", "centro_de_custo"]).optional().describe("Padrão: categoria."),
    tipo: z.enum(["receita", "despesa"]).optional().describe("Só receitas ou só despesas. Vazio = ambos."),
    categorias: z.array(z.string().max(100)).max(30).optional().describe("Só estas categorias (nomes como em financeiro_categorias)."),
    limite: z.number().int().min(1).max(500).optional().describe("Máximo de linhas na resposta (padrão 100)."),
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
    let soCategorias: Set<string> | null = null;
    if (input.categorias?.length) {
      soCategorias = new Set();
      for (const nome of input.categorias) {
        const achada = acharCategoria(cats.categorias, nome);
        if ("error" in achada) return fail(achada.error);
        soCategorias.add(achada.categoria.id);
      }
    }
    const { de, ate } = intervaloDosMeses(periodo.meses);
    const lidos = await carregarLancamentos(sb, { de, ate, campo: regime === "caixa" ? "caixa" : "competencia", empresa: emp.filtro });
    if ("error" in lidos) return fail(lidos.error);
    const lancs = soCategorias ? lidos.lancamentos.filter((l) => l.categoria_id && soCategorias!.has(l.categoria_id)) : lidos.lancamentos;

    const por = input.agrupar_por ?? "categoria";
    const linhas: any[] = por === "categoria"
      ? totaisPorCategoria(lancs, cats.categorias, periodo.meses, regime)
      : totaisAgrupados(lancs, cats.categorias, periodo.meses, regime, por);
    const filtradas = linhas.filter((t) => !input.tipo || t.tipo === input.tipo);
    const limite = input.limite ?? 100;
    const qualidade = qualidadeDosDados(lidos.lancamentos, cats.categorias, periodo.meses, regime);
    if (lidos.truncado) qualidade.avisos.unshift("A consulta passou do limite de linhas; os números estão incompletos. Use um período menor.");
    return ok({
      empresa: emp.rotulo,
      regime,
      agrupado_por: por,
      periodo: { de: periodo.meses[0].slice(0, 7), ate: periodo.meses[periodo.meses.length - 1].slice(0, 7) },
      meses: periodo.meses.length,
      linhas: filtradas.slice(0, limite),
      linhas_omitidas: Math.max(0, filtradas.length - limite),
      avisos: qualidade.avisos,
    });
  },
});
