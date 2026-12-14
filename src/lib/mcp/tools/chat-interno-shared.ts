import type { ToolContext } from "@lovable.dev/mcp-js";
import { clienteComMenu } from "./permissao";
import { acharPessoa, conversaDiretaEntre, participa, type ConversaInterna, type Pessoa } from "../../chat-interno";

/** Slug do menu Comunicação interna › Chat (mesma regra de menus da tela, via menu_liberado). */
export const MENU_CHAT_INTERNO = "chat-operadores";

export const CAMPOS_CONVERSA =
  "id, subject, created_by, created_by_name, recipient_user_id, is_group, is_locked, closed_at, last_message_at";

/** Cliente do usuário conectado (RLS dele), só com o menu Chat liberado. */
export async function clienteChatInterno(ctx: ToolContext) {
  return clienteComMenu(ctx, MENU_CHAT_INTERNO);
}

/** Pessoas que aparecem na tela "Nova conversa": ativas e que não são só Painel TV. */
export async function pessoasDoChat(supabase: any): Promise<Pessoa[]> {
  const { data } = await supabase
    .from("profiles")
    .select("user_id, name")
    .eq("is_active", true)
    .eq("panel_only", false)
    .order("name");
  return ((data as any[]) ?? []).filter((p) => p.user_id && p.name);
}

export async function nomesPorId(supabase: any, ids: string[]): Promise<Record<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  if (!unicos.length) return {};
  const { data } = await supabase.from("profiles").select("user_id, name").in("user_id", unicos);
  const out: Record<string, string> = {};
  for (const p of (data as any[]) ?? []) if (p.user_id && p.name) out[p.user_id] = p.name;
  return out;
}

/** Conversa pelo id, só se o usuário participa dela (admin/gestor vendo conversa alheia não conta). */
export async function conversaMinha(
  supabase: any,
  chatId: string,
  userId: string,
): Promise<{ conversa: ConversaInterna; participantes: string[] } | { error: string }> {
  const { data: conversa, error } = await supabase.from("operator_chats").select(CAMPOS_CONVERSA).eq("id", chatId).maybeSingle();
  if (error) return { error: error.message };
  if (!conversa) return { error: "Conversa não encontrada." };
  const { data: parts } = await supabase.from("operator_chat_participants").select("user_id").eq("chat_id", chatId);
  const participantes = ((parts as any[]) ?? []).map((p) => p.user_id);
  if (!participa(conversa, participantes, userId)) return { error: "Você não participa dessa conversa." };
  return { conversa, participantes };
}

/** Conversa direta já existente entre o usuário e a outra pessoa (a tela mantém um histórico por par). */
export async function conversaDireta(supabase: any, userId: string, outro: string): Promise<ConversaInterna | null> {
  const { data } = await supabase
    .from("operator_chats")
    .select(CAMPOS_CONVERSA)
    .or(`and(created_by.eq.${userId},recipient_user_id.eq.${outro}),and(created_by.eq.${outro},recipient_user_id.eq.${userId})`)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(10);
  return conversaDiretaEntre((data as any[]) ?? [], userId, outro);
}

/** Pessoa pelo nome falado, com a mensagem certa quando não dá para escolher. */
export async function pessoaPeloNome(
  supabase: any,
  falado: string,
): Promise<{ pessoa: Pessoa } | { error: string }> {
  const r = acharPessoa(falado, await pessoasDoChat(supabase));
  if (r.pessoa) return { pessoa: r.pessoa };
  const nomes = r.candidatos.map((p) => `${p.name} (${p.user_id})`).join("; ");
  if (r.parecido)
    return { error: `Não achei "${falado}" exato. Parecido: ${nomes}. Pergunte ao usuário se é essa pessoa e use o destinatario_id dela.` };
  if (r.candidatos.length) return { error: `"${falado}" serve para mais de uma pessoa: ${nomes}. Pergunte ao usuário qual.` };
  return { error: `Não achei ninguém ativo chamado "${falado}" no chat interno.` };
}
