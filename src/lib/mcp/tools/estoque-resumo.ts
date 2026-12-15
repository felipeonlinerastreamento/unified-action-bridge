import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { resumoPorModelo, type Situacao } from "../../disponibilidade";
import { falha, resposta } from "./permissao";
import { clienteEstoque, textoFiltro } from "./estoque-shared";

export default defineTool({
  name: "estoque_resumo",
  title: "Estoque: saldo por modelo",
  description:
    "Saldo da Disponibilidade Física por modelo de equipamento: quantos estão disponíveis, reservados, com técnico, entregues na base, em manutenção e descarte (instalados não contam). Também mostra quantos estão com cada técnico.",
  inputSchema: {
    modelo: z.string().max(80).optional().describe("Filtra pelo modelo (busca parcial)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteEstoque(ctx);
    if ("error" in c) return falha(c.error);
    const itens: { modelo: string | null; situacao: Situacao; tecnico_nome: string | null }[] = [];
    for (let de = 0; de < 20000; de += 1000) {
      let q = c.supabase.from("estoque_disponibilidade").select("modelo, situacao, tecnico_nome").neq("situacao", "instalado").range(de, de + 999);
      const m = textoFiltro(input.modelo);
      if (m) q = q.ilike("modelo", `%${m}%`);
      const { data, error } = await q;
      if (error) return falha(error.message);
      itens.push(...((data ?? []) as any[]));
      if (!data || data.length < 1000) break;
    }
    const porTecnico = new Map<string, number>();
    for (const i of itens) if (i.situacao === "com_tecnico") porTecnico.set(i.tecnico_nome || "(sem nome)", (porTecnico.get(i.tecnico_nome || "(sem nome)") ?? 0) + 1);
    return resposta({
      total: itens.length,
      por_modelo: resumoPorModelo(itens).map(({ instalado: _i, ...r }) => r),
      com_tecnico: [...porTecnico.entries()].map(([tecnico, quantidade]) => ({ tecnico, quantidade })).sort((a, b) => b.quantidade - a.quantidade),
    });
  },
});
