import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { rotuloSituacao } from "../../disponibilidade";
import { falha, resposta } from "./permissao";
import { clienteEstoque, itemDaDisponibilidade } from "./estoque-shared";

export default defineTool({
  name: "estoque_historico",
  title: "Estoque: histórico do equipamento",
  description: "Últimas movimentações de um equipamento (série/IMEI): de qual situação para qual, quem fez, quando e a observação.",
  inputSchema: {
    serie: z.string().trim().min(3).max(80).describe("Série/IMEI do equipamento."),
    limit: z.number().int().min(1).max(50).default(15),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteEstoque(ctx);
    if ("error" in c) return falha(c.error);
    const item = await itemDaDisponibilidade(c.supabase, input.serie);
    if (!item) return falha("Série não encontrada na Disponibilidade Física.");
    const { data, error } = await c.supabase
      .from("estoque_disponibilidade_eventos")
      .select("de, para, observacao, user_nome, created_at")
      .eq("serie", item.serie)
      .order("created_at", { ascending: false })
      .limit(input.limit ?? 15);
    if (error) return falha(error.message);
    return resposta({
      serie: item.serie,
      modelo: item.modelo,
      situacao_atual: rotuloSituacao(item.situacao),
      tecnico_nome: item.tecnico_nome,
      eventos: ((data ?? []) as any[]).map((e) => ({ ...e, de: e.de ? rotuloSituacao(e.de) : null, para: rotuloSituacao(e.para) })),
    });
  },
});
