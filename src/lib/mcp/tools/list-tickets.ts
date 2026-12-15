import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { clienteComMenu } from "./permissao";
import { comDias, limiteSemAtualizacao, ordemDe, STATUS_EM_ABERTO } from "../../chamados-movimento";

export default defineTool({
  name: "list_tickets",
  title: "Listar atendimentos",
  description:
    "Lista atendimentos (chamados) com filtros de status, setor, placa, telefone, período de criação e tempo sem atualização. " +
    "Cada chamado traz ultima_atualizacao (a mais recente entre a alteração do chamado, o último comentário/encaminhamento/e-mail e a última atividade), " +
    "dias_sem_atualizacao, ultimo_comentario_em/tipo, a última mensagem da conversa do WhatsApp ligada (conversa_ultima_mensagem_em, conversa_ultima_mensagem_nossa) " +
    "e cliente_respondeu_depois (o cliente escreveu na conversa depois da última atualização). total = quantos chamados batem com os filtros, além dos listados. " +
    "Para chamados parados: em_aberto=true, sem_atualizacao_dias=N e ordem=mais_parados.",
  inputSchema: {
    status: z.string().optional().describe("Status exato: aberto, em_andamento, reaberto ou finalizado."),
    em_aberto: z.boolean().optional().describe("Só chamados não finalizados (aberto, em_andamento ou reaberto)."),
    sector: z.string().optional().describe("Nome do setor (busca parcial)."),
    plate: z.string().optional().describe("Placa do veículo (busca parcial)."),
    phone: z.string().optional().describe("Telefone do contato (busca parcial)."),
    created_from: z.string().optional().describe("Data inicial ISO (ex.: 2026-09-01)."),
    created_to: z.string().optional().describe("Data final ISO (ex.: 2026-09-30)."),
    sem_atualizacao_dias: z.number().int().min(0).max(3650).optional()
      .describe("Só chamados sem nenhuma atualização há pelo menos N dias."),
    sem_responsavel: z.boolean().optional().describe("Só chamados sem responsável."),
    ordem: z.enum(["mais_recentes", "mais_parados", "atualizados_recentemente"]).optional()
      .describe("mais_recentes (criação, padrão), mais_parados (última atualização mais antiga primeiro) ou atualizados_recentemente."),
    limit: z.number().int().min(1).max(100).default(25).describe("Máximo de registros (1-100)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteComMenu(ctx, "atendimentos");
    if ("error" in c) return { content: [{ type: "text", text: c.error }], isError: true };
    const supabase = c.supabase;
    const { coluna, ascendente } = ordemDe(input.ordem);
    let query = supabase
      .from("service_tickets_movimento")
      .select(
        "id, protocol_number, status, priority, sector, category, subcategory_name, plate, contact_name, contact_phone, assigned_to, created_at, closed_at, notes, " +
          "ultima_atualizacao, ultimo_comentario_em, ultimo_comentario_tipo, ultima_atividade_em, conversa_ultima_mensagem_em, conversa_ultima_mensagem_nossa",
        { count: "exact" }
      )
      .order(coluna, { ascending: ascendente })
      .limit(input.limit ?? 25);

    if (input.status) query = query.eq("status", input.status as any);
    if (input.em_aberto) query = query.in("status", [...STATUS_EM_ABERTO]);
    if (input.sector) query = query.ilike("sector", `%${input.sector}%`);
    if (input.plate) query = query.ilike("plate", `%${input.plate}%`);
    if (input.phone) query = query.ilike("contact_phone", `%${input.phone}%`);
    if (input.created_from) query = query.gte("created_at", input.created_from);
    if (input.created_to) query = query.lte("created_at", input.created_to);
    if (input.sem_atualizacao_dias !== undefined) query = query.lt("ultima_atualizacao", limiteSemAtualizacao(input.sem_atualizacao_dias));
    if (input.sem_responsavel) query = query.is("assigned_to", null);

    const { data, error, count } = await query;
    if (error) {
      const semVisao = /service_tickets_movimento/.test(error.message ?? "");
      return {
        content: [{ type: "text", text: semVisao ? `${error.message} (a migração 0143 precisa estar aplicada)` : error.message }],
        isError: true,
      };
    }

    const agora = new Date();
    const tickets = (data ?? []).map((t: any) => comDias(t, agora));
    const out = { total: count ?? tickets.length, count: tickets.length, tickets };
    return {
      content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
      structuredContent: out,
    };
  },
});
