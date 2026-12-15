import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";
import { falha, resposta } from "./permissao";
import { filtrarPeriodo, formatarSP, ROTULO_SITUACAO, situacaoLembrete } from "../../crm-lembretes";

/** Cliente do usuário, só com a aba CRM › Oportunidades liberada (mesma regra da tabela). */
export async function clienteOportunidades(ctx: any): Promise<{ supabase: any; userId: string } | { error: string }> {
  if (!ctx.isAuthenticated()) return { error: "Não autenticado" };
  const supabase: any = supabaseForUser(ctx);
  const { data, error } = await supabase.rpc("crm_tab_allowed", { _tab: "pipeline" });
  if (error) return { error: `Não consegui conferir a permissão (${error.message}).` };
  if (data !== true) return { error: "Sem acesso ao CRM › Oportunidades no Gestão Online." };
  return { supabase, userId: ctx.getUserId() };
}

export default defineTool({
  name: "crm_lembretes",
  title: "CRM: lembretes das oportunidades",
  description:
    "Lembretes que o usuário marcou nas notas das oportunidades do CRM (data/hora, nota, oportunidade, empresa e situação). " +
    "Use para responder 'o que tenho para lembrar hoje?' ou montar a agenda do dia. Por padrão só os lembretes do próprio usuário.",
  inputSchema: {
    periodo: z.enum(["hoje", "atrasados", "proximos_7_dias", "pendentes", "todos"]).default("pendentes")
      .describe("hoje = pendentes de hoje; atrasados = já passaram e não foram concluídos; pendentes = todos não concluídos."),
    todos_usuarios: z.boolean().default(false).describe("true = lembretes de toda a equipe (que o usuário pode ver), não só os dele."),
    limit: z.number().int().min(1).max(200).default(50),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteOportunidades(ctx);
    if ("error" in c) return falha(c.error);
    let q = c.supabase
      .from("crm_oportunidade_lembretes")
      .select("id, nota, lembrar_em, notificado_em, concluido_em, user_id, opportunity_id, crm_opportunities(title, company_name, contact_name, contact_phone)")
      .order("lembrar_em", { ascending: true })
      .limit(1000);
    if (!input.todos_usuarios) q = q.eq("user_id", c.userId);
    if (input.periodo !== "todos") q = q.is("concluido_em", null);
    const { data, error } = await q;
    if (error) return falha(error.message.includes("does not exist") ? "Lembretes ainda não disponíveis (migração 0147 pendente)." : error.message);
    const agora = new Date();
    const lista = filtrarPeriodo((data ?? []) as any[], input.periodo ?? "pendentes", agora).slice(0, input.limit ?? 50);
    const ids = [...new Set(lista.map((l: any) => l.user_id))];
    const { data: perfis } = ids.length ? await c.supabase.from("profiles").select("user_id, name").in("user_id", ids) : { data: [] };
    const nome = new Map(((perfis ?? []) as any[]).map((p) => [p.user_id, p.name]));
    return resposta({
      periodo: input.periodo,
      total: lista.length,
      lembretes: lista.map((l: any) => ({
        id: l.id,
        quando: formatarSP(l.lembrar_em),
        lembrar_em: l.lembrar_em,
        situacao: ROTULO_SITUACAO[situacaoLembrete(l, agora)],
        nota: l.nota,
        para: nome.get(l.user_id) ?? null,
        oportunidade: l.crm_opportunities?.title ?? null,
        empresa: l.crm_opportunities?.company_name ?? null,
        contato: l.crm_opportunities?.contact_name ?? null,
        telefone: l.crm_opportunities?.contact_phone ?? null,
        link: `/crm?tab=pipeline&opp=${l.opportunity_id}`,
      })),
    });
  },
});
