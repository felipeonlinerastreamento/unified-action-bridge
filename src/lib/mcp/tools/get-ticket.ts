import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { clienteComMenu } from "./permissao";
import { comDias } from "../../chamados-movimento";

export default defineTool({
  name: "get_ticket",
  title: "Detalhes do atendimento",
  description:
    "Retorna os detalhes de um atendimento pelo número de protocolo ou pelo id, com a última atualização " +
    "(ultima_atualizacao, dias_sem_atualizacao, último comentário, última mensagem da conversa e cliente_respondeu_depois).",
  inputSchema: {
    protocol_number: z.number().int().optional().describe("Número do protocolo do chamado."),
    ticket_id: z.string().uuid().optional().describe("Identificador do chamado."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    if (!input.protocol_number && !input.ticket_id) {
      throw new ToolError("Informe protocol_number ou ticket_id.");
    }
    const c = await clienteComMenu(ctx, "atendimentos");
    if ("error" in c) return { content: [{ type: "text", text: c.error }], isError: true };
    const supabase = c.supabase;
    let query = supabase.from("service_tickets").select("*").limit(1);
    if (input.ticket_id) query = query.eq("id", input.ticket_id);
    else query = query.eq("protocol_number", input.protocol_number!);

    const { data, error } = await query.maybeSingle();
    if (error) return { content: [{ type: "text", text: error.message }], isError: true };
    if (!data) return { content: [{ type: "text", text: "Atendimento não encontrado." }], isError: true };

    // Última atualização (visão 0143). Se a visão não responder, o detalhe sai assim mesmo, sem esses campos.
    const mov = await supabase
      .from("service_tickets_movimento")
      .select("ultima_atualizacao, ultimo_comentario_em, ultimo_comentario_tipo, ultima_atividade_em, conversa_ultima_mensagem_em, conversa_ultima_mensagem_nossa")
      .eq("id", data.id)
      .maybeSingle();
    const ticket = mov.data ? comDias({ ...data, ...mov.data }) : data;

    return {
      content: [{ type: "text", text: JSON.stringify(ticket, null, 2) }],
      structuredContent: { ticket },
    };
  },
});
