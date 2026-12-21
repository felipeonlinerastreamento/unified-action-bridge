import { defineTool } from "@lovable.dev/mcp-js";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "whoami",
  title: "Quem sou eu",
  description: "Retorna o perfil do usuário conectado (nome, e-mail, cargo, setores) e os módulos que ele pode usar pelo Claude.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_input, ctx) => {
    if (!ctx.isAuthenticated()) {
      return { content: [{ type: "text", text: "Não autenticado" }], isError: true };
    }
    const supabase = supabaseForUser(ctx);
    const userId = ctx.getUserId();

    const [{ data: profile }, { data: roles }, { data: sectors }, estoque, atendimentos, central, chatInterno, financeiro, contratos] = await Promise.all([
      supabase.from("profiles").select("name, is_active, panel_only").eq("user_id", userId!).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", userId!),
      supabase
        .from("user_sector_assignments")
        .select("sectors:sector_id(name)")
        .eq("user_id", userId!),
      supabase.rpc("menu_liberado", { _slug: "estoque" }),
      supabase.rpc("menu_liberado", { _slug: "atendimentos" }),
      supabase.rpc("menu_liberado", { _slug: "central" }),
      supabase.rpc("menu_liberado", { _slug: "chat-operadores" }),
      supabase.rpc("can_access_finance"),
      supabase.rpc("contratos_allowed"),
    ]);

    const result = {
      user_id: userId,
      email: ctx.getUserEmail() ?? null,
      full_name: (profile as any)?.name ?? null,
      is_active: (profile as any)?.is_active ?? null,
      roles: (roles ?? []).map((r: any) => r.role),
      sectors: (sectors ?? []).map((s: any) => s?.sectors?.name).filter(Boolean),
      // Módulos que este usuário pode usar pelo Claude (mesma regra dos menus da tela).
      modulos: {
        estoque: estoque.data === true,
        atendimentos: atendimentos.data === true,
        conversas: central.data === true,
        chat_interno: chatInterno.data === true,
        financeiro: financeiro.data === true,
        contratos: contratos.data === true,
      },
    };

    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      structuredContent: result,
    };
  },
});
