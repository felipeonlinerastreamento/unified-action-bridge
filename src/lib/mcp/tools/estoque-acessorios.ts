import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { falha, resposta } from "./permissao";
import { clienteEstoque, textoFiltro } from "./estoque-shared";

export default defineTool({
  name: "estoque_acessorios",
  title: "Estoque: acessórios",
  description: "Saldo dos acessórios ativos (nome, tipo, modelo, saldo, estoque mínimo e se está abaixo do mínimo).",
  inputSchema: {
    busca: z.string().max(80).optional().describe("Nome, tipo ou modelo (busca parcial)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteEstoque(ctx);
    if ("error" in c) return falha(c.error);
    let q = c.supabase.from("accessory_catalog").select("name, tipo, modelo, saldo, estoque_minimo").eq("ativo", true).order("name").limit(300);
    const b = textoFiltro(input.busca);
    if (b) q = q.or(`name.ilike.%${b}%,tipo.ilike.%${b}%,modelo.ilike.%${b}%`);
    const { data, error } = await q;
    if (error) return falha(error.message);
    const itens = ((data ?? []) as any[]).map((a) => ({ ...a, abaixo_do_minimo: Number(a.saldo) < Number(a.estoque_minimo ?? 0) }));
    return resposta({ quantidade: itens.length, acessorios: itens });
  },
});
