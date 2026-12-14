import type { ToolContext } from "@lovable.dev/mcp-js";
import { supabaseForUser } from "../supabase";

/** Rótulo do menu para a mensagem de bloqueio. */
const ROTULO: Record<string, string> = { estoque: "Estoque", atendimentos: "Atendimentos", central: "Chat / Central de Atendimento", "chat-operadores": "Comunicação interna › Chat" };

/**
 * Cliente do usuário conectado, só se o menu estiver liberado para ele (mesma regra da tela,
 * pela função SQL menu_liberado). Quem tem só o setor Estoque não usa chamados nem conversas pelo Claude.
 */
export async function clienteComMenu(ctx: ToolContext, slug: string): Promise<{ supabase: any } | { error: string }> {
  if (!ctx.isAuthenticated()) return { error: "Não autenticado" };
  const supabase: any = supabaseForUser(ctx);
  const { data, error } = await supabase.rpc("menu_liberado", { _slug: slug });
  if (error) return { error: `Não consegui conferir a permissão (${error.message}). A migração 0142 precisa estar aplicada.` };
  if (data !== true) return { error: `Sem acesso ao menu ${ROTULO[slug] ?? slug} no Gestão Online.` };
  return { supabase };
}

export const falha = (text: string): any => ({ content: [{ type: "text" as const, text }], isError: true });
export const resposta = (obj: unknown): any => ({
  content: [{ type: "text" as const, text: JSON.stringify(obj, null, 2) }],
  structuredContent: obj as Record<string, unknown>,
});
