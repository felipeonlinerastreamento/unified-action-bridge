import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { financeClient, fail, ok } from "./financeiro-shared";
import { hojeSP, round2, statusVisivel } from "@/lib/finance";
import { filtrarLancamentos, fimDoMes, normalizarMes } from "@/lib/finance-analise";
import { acharCategoria, carregarCategorias, carregarLancamentos, resolverEmpresa } from "./financeiro-leitura";
import { empresaSchema } from "./financeiro-schemas";

const dataSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD");

export default defineTool({
  name: "financeiro_lancamentos",
  title: "Financeiro: lançamentos",
  description:
    "Lista lançamentos (contas a pagar e a receber) com filtros de período, campo de data, empresa, categoria, tipo, status (inclusive vencido) e texto " +
    "na contraparte/descrição. Devolve o total encontrado e as somas, além dos itens da página. Padrão: competência do mês atual. Só leitura.",
  inputSchema: {
    de: dataSchema.optional().describe("Data inicial (AAAA-MM-DD). Padrão: 1º dia do mês atual."),
    ate: dataSchema.optional().describe("Data final (AAAA-MM-DD). Padrão: último dia do mês de 'de'."),
    campo_data: z.enum(["competencia", "vencimento", "pagamento"]).optional().describe("Qual data o período filtra. Padrão: competencia."),
    tipo: z.enum(["pagar", "receber"]).optional(),
    status: z.enum(["aberto", "pago", "cancelado", "vencido"]).optional().describe("vencido = aberto com vencimento antes de hoje."),
    empresa: empresaSchema,
    categoria: z.string().max(100).optional().nullable().describe("Nome da categoria (como em financeiro_categorias)."),
    texto: z.string().max(100).optional().nullable().describe("Busca em contraparte, descrição, observação e CPF/CNPJ."),
    limite: z.number().int().min(1).max(500).optional().describe("Itens por página (padrão 50, máximo 500)."),
    pagina: z.number().int().min(1).max(1000).optional().describe("Página (padrão 1)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await financeClient(ctx);
    if ("error" in c) return fail(c.error);
    const sb = c.supabase;
    const hoje = hojeSP();
    const de = input.de ?? (normalizarMes(hoje) as string);
    const ate = input.ate ?? fimDoMes(normalizarMes(de) as string);
    if (de > ate) return fail("A data inicial é depois da final.");
    const campo = input.campo_data ?? "competencia";

    const emp = await resolverEmpresa(sb, input.empresa);
    if ("error" in emp) return fail(emp.error);
    const cats = await carregarCategorias(sb);
    if ("error" in cats) return fail(cats.error);
    let categoriaId: string | null = null;
    if (input.categoria) {
      const achada = acharCategoria(cats.categorias, input.categoria);
      if ("error" in achada) return fail(achada.error);
      categoriaId = achada.categoria.id;
    }

    const lidos = await carregarLancamentos(sb, { de, ate, campo, tipo: input.tipo ?? null, empresa: emp.filtro, categoriaId });
    if ("error" in lidos) return fail(lidos.error);
    const filtrados = filtrarLancamentos(lidos.lancamentos, { status: input.status ?? null, texto: input.texto ?? null }, hoje);

    const dataDe = (l: any) => (campo === "pagamento" ? l.data_pagamento : campo === "vencimento" ? l.vencimento : l.competencia) ?? "";
    filtrados.sort((a, b) => dataDe(b).localeCompare(dataDe(a)) || Number(b.valor) - Number(a.valor));

    const catById = new Map(cats.categorias.map((x) => [x.id, x]));
    const { data: emps } = await sb.from("fin_empresas").select("id, codigo");
    const codEmp = new Map((emps ?? []).map((e: any) => [e.id, e.codigo]));
    const soma = (t?: "pagar" | "receber") => round2(filtrados.filter((l) => !t || l.tipo === t).reduce((s, l) => s + Number(l.valor || 0), 0));

    const limite = input.limite ?? 50;
    const pagina = input.pagina ?? 1;
    const itens = filtrados.slice((pagina - 1) * limite, pagina * limite).map((l) => {
      const cat = l.categoria_id ? catById.get(l.categoria_id) : undefined;
      return {
        id: l.id,
        tipo: l.tipo,
        status: statusVisivel(l, hoje),
        valor: Number(l.valor),
        valor_pago: l.valor_pago ?? null,
        competencia: l.competencia?.slice(0, 7) ?? null,
        vencimento: l.vencimento ?? null,
        data_pagamento: l.data_pagamento ?? null,
        categoria: cat?.nome ?? null,
        grupo_dre: cat?.grupo_dre ?? null,
        empresa: l.empresa_id ? codEmp.get(l.empresa_id) ?? null : null,
        contraparte: l.contraparte ?? null,
        descricao: l.descricao ?? null,
        origem: l.origem ?? null,
        revisado: l.revisado ?? null,
      };
    });
    return ok({
      filtros: { de, ate, campo_data: campo, empresa: emp.rotulo, tipo: input.tipo ?? "todos", status: input.status ?? "todos", categoria: input.categoria ?? null, texto: input.texto ?? null },
      total_encontrado: filtrados.length,
      soma: { total: soma(), a_pagar: soma("pagar"), a_receber: soma("receber") },
      pagina,
      paginas: Math.max(1, Math.ceil(filtrados.length / limite)),
      itens,
      ...(lidos.truncado ? { aviso: "A consulta passou do limite de linhas; use um período menor." } : {}),
    });
  },
});
