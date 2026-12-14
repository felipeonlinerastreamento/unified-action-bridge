import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { falha, resposta } from "./permissao";
import { clienteOportunidades } from "./crm-lembretes";

export default defineTool({
  name: "crm_lembrete_concluir",
  title: "CRM: concluir lembrete",
  description: "Marca como concluído um lembrete de oportunidade (id vindo de `crm_lembretes`). Confirme com o usuário qual lembrete antes de concluir.",
  inputSchema: { id: z.string().uuid().describe("id do lembrete, como veio de crm_lembretes.") },
  annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteOportunidades(ctx);
    if ("error" in c) return falha(c.error);
    const { data, error } = await c.supabase
      .from("crm_oportunidade_lembretes")
      .update({ concluido_em: new Date().toISOString() })
      .eq("id", input.id)
      .is("concluido_em", null)
      .select("id, nota")
      .maybeSingle();
    if (error) return falha(error.message);
    if (!data) return falha("Lembrete não encontrado ou já concluído.");
    return resposta({ concluido: true, id: data.id, nota: data.nota });
  },
});
