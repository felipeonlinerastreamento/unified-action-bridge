// Revisão de materiais: funções do servidor para a tela (Aplicações › Revisão de materiais) e para o cartão
// de Configurações › Integrações. Usar a tela: menu "revisao-materiais" (menu_liberado). Chaves das IAs: só admin;
// status das chaves: admin/gestor. As revisões são criadas pelo cliente do usuário (RLS); as respostas, pelo servidor.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PROVEDORES } from "@/lib/revisao-materiais";

const adminDb = async (): Promise<any> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

async function papel(supabase: any, userId: string) {
  const [{ data: a }, { data: g }] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_role", { _user_id: userId, _role: "gestor" }),
  ]);
  return { admin: a === true, gestor: a === true || g === true };
}

async function assertMenu(supabase: any) {
  const { data } = await supabase.rpc("menu_liberado", { _slug: "revisao-materiais" });
  if (data !== true) throw new Error("O menu Revisão de materiais não está liberado para o seu setor.");
}

const provedor = z.enum(PROVEDORES as [string, ...string[]]);

/** Quem pode usar a tela e quais IAs estão com chave. */
export const acessoRevisao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const { data } = await supabase.rpc("menu_liberado", { _slug: "revisao-materiais" });
    if (data !== true) return { ok: false as const, gestor: false, disponiveis: [] as string[] };
    const { configRevisao, provedoresDisponiveis } = await import("@/lib/revisao-materiais.server");
    const cfg = await configRevisao();
    return { ok: true as const, gestor: (await papel(supabase, userId)).gestor, disponiveis: provedoresDisponiveis(cfg) as string[] };
  });

/** Manda a revisão (já criada pela tela) às IAs escolhidas. Também serve para rodar de novo uma IA. */
export const iniciarRevisaoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ revisaoId: z.string().uuid(), provedores: z.array(provedor).min(1).max(4) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertMenu(supabase);
    // A revisão precisa estar visível para quem pede (mesma regra da tela).
    const { data: rev } = await supabase.from("revisao_materiais").select("id").eq("id", data.revisaoId).maybeSingle();
    if (!rev) throw new Error("Revisão não encontrada.");
    const { iniciarRevisao } = await import("@/lib/revisao-materiais.server");
    return iniciarRevisao(data.revisaoId, data.provedores as any);
  });

/** Confere no Manus as tarefas desta revisão (a tela chama enquanto alguma está rodando). */
export const atualizarRevisaoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ revisaoId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertMenu(supabase);
    const { atualizarManus, atualizarConversaManus } = await import("@/lib/revisao-materiais.server");
    await Promise.all([atualizarManus(data.revisaoId), atualizarConversaManus(data.revisaoId)]);
    return { ok: true };
  });

/**
 * Conversa: a tela grava a mensagem da equipe (com anexo, pelo cliente do usuário) e pede aqui que as IAs
 * escolhidas respondam a ela.
 */
export const responderConversaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ revisaoId: z.string().uuid(), mensagemId: z.string().uuid(), provedores: z.array(provedor).min(1).max(4) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertMenu(supabase);
    const { data: msg } = await supabase.from("revisao_materiais_mensagens").select("id, created_by").eq("id", data.mensagemId).eq("revisao_id", data.revisaoId).maybeSingle();
    if (!msg || msg.created_by !== userId) throw new Error("Mensagem não encontrada.");
    const { responderConversa } = await import("@/lib/revisao-materiais.server");
    return responderConversa(data.revisaoId, data.mensagemId, data.provedores as any);
  });

/** Regras da marca e dados corretos (admin/gestor). */
export const salvarRegrasRevisaoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ regras_marca: z.string().max(8000), dados_corretos: z.string().max(8000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId)).gestor) throw new Error("Só administradores e gestores alteram as regras.");
    const { data: linhas, error } = await supabase.from("revisao_materiais_config")
      .update({ ...data, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", 1).select("id");
    if (error) throw new Error(error.message);
    if (!linhas?.length) throw new Error("Sem permissão para salvar as regras.");
    return { ok: true };
  });

/** Contexto geral da empresa, que todas as salas recebem antes da descrição da sala (admin/gestor). */
export const salvarContextoGeralRevisaoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ contexto_geral: z.string().max(20000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId)).gestor) throw new Error("Só administradores e gestores alteram o contexto geral.");
    const { data: linhas, error } = await supabase.from("revisao_materiais_config")
      .update({ contexto_geral: data.contexto_geral, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", 1).select("id");
    if (error) throw new Error(error.message);
    if (!linhas?.length) throw new Error("Sem permissão para salvar o contexto geral.");
    return { ok: true };
  });

/** Status das chaves para Configurações › Integrações (admin/gestor). */
export const integracaoRevisao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId)).gestor) throw new Error("Só administradores e gestores.");
    const { configRevisao, testarChave, MODELO_OPENAI_PADRAO, MODELO_MUSE_PADRAO, PERFIL_MANUS_PADRAO } = await import("@/lib/revisao-materiais.server");
    const c = await configRevisao();
    // Testa cada chave salva ao mesmo tempo (listas leves, não gastam análise).
    const teste = (q: "claude" | "chatgpt" | "muse" | "manus", tem: boolean) => (tem ? testarChave(q) : Promise.resolve({ ok: false, erro: null }));
    const [tc, to, tm, tma] = await Promise.all([teste("claude", c.claude), teste("chatgpt", !!c.openai), teste("muse", !!c.muse), teste("manus", !!c.manus)]);
    const testadoEm = new Date().toISOString();
    return {
      testadoEm,
      claude: { configurado: c.claude, modelo: "Claude (chave do sistema)", origem: c.claude ? "ambiente" : null, conectado: c.claude && tc.ok, erro: tc.erro },
      chatgpt: c.openai ? { configurado: true, modelo: c.openai.modelo, origem: c.openai.origem, conectado: to.ok, erro: to.erro } : { configurado: false, modelo: MODELO_OPENAI_PADRAO, origem: null, conectado: false, erro: null },
      muse: c.muse ? { configurado: true, modelo: c.muse.modelo, fonte: c.muse.fonte === "meta" ? "chave da Meta" : "chave da OpenRouter", origem: c.muse.origem, conectado: tm.ok, erro: tm.erro } : { configurado: false, modelo: MODELO_MUSE_PADRAO, origem: null, conectado: false, erro: null },
      manus: c.manus ? { configurado: true, modelo: c.manus.perfil, origem: c.manus.origem, conectado: tma.ok, erro: tma.erro } : { configurado: false, modelo: PERFIL_MANUS_PADRAO, origem: null, conectado: false, erro: null },
    };
  });

const CAMPOS = {
  chatgpt: { chave: "OPENAI_API_KEY", modelo: "OPENAI_MODELO" },
  muse: { chave: "OPENROUTER_API_KEY", modelo: "MUSE_MODELO" },
  manus: { chave: "MANUS_API_KEY", modelo: "MANUS_PERFIL" },
} as const;

/**
 * Salva (ou apaga) a chave de uma IA e o modelo/perfil (só admin) e testa a chave na hora.
 * Chave vazia com apagar = remove; chave vazia sem apagar = só troca o modelo.
 */
export const salvarChaveRevisaoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    qual: z.enum(["chatgpt", "muse", "manus"]),
    chave: z.string().trim().max(500),
    modelo: z.string().trim().max(120).regex(/^[A-Za-z0-9._:/-]*$/, "Modelo inválido."),
    apagar: z.boolean().default(false),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId)).admin) throw new Error("Só administradores alteram as chaves das IAs.");
    if (data.qual === "manus" && data.modelo && !["lite", "standard", "max"].includes(data.modelo)) throw new Error("Perfil do Manus: lite, standard ou max.");
    const db = await adminDb();
    const campos = CAMPOS[data.qual];
    const agora = new Date().toISOString();
    if (data.apagar) {
      await db.from("integracoes_segredos").delete().in("chave", [campos.chave, campos.modelo]);
    } else {
      const linhas: { chave: string; valor: string }[] = [];
      if (data.chave) linhas.push({ chave: campos.chave, valor: data.chave.replace(/^["'\s]+|["'\s]+$/g, "") });
      if (data.modelo) linhas.push({ chave: campos.modelo, valor: data.modelo });
      for (const l of linhas) {
        const { error } = await db.from("integracoes_segredos").upsert({ ...l, updated_by: userId, updated_at: agora });
        if (error) throw new Error(`Não foi possível salvar (${error.message}).`);
      }
    }
    const { limparCacheRevisao, testarChave } = await import("@/lib/revisao-materiais.server");
    limparCacheRevisao();
    if (data.apagar) return { ok: true, erro: null };
    return testarChave(data.qual);
  });

/** Salas: a tela grava a mensagem na conversa da sala e pede aqui que as IAs escolhidas respondam. */
export const responderSalaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversaId: z.string().uuid(), mensagemId: z.string().uuid(), provedores: z.array(provedor).min(1).max(4) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertMenu(supabase);
    const { data: msg } = await supabase.from("revisao_materiais_mensagens").select("id, created_by").eq("id", data.mensagemId).eq("conversa_id", data.conversaId).maybeSingle();
    if (!msg || msg.created_by !== userId) throw new Error("Mensagem não encontrada.");
    const { responderSala } = await import("@/lib/revisao-materiais.server");
    // O Claude da sala consulta o sistema com o login de quem perguntou (mesmas permissões da tela).
    const token = (context as any).accessToken as string | undefined;
    return responderSala(data.conversaId, data.mensagemId, data.provedores as any, token ? { token, userId } : undefined);
  });

/** Confere no Manus as respostas de uma conversa de sala (a tela chama enquanto alguma está chegando). */
export const atualizarSalaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ conversaId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertMenu(supabase);
    const { atualizarSalaManus } = await import("@/lib/revisao-materiais.server");
    await atualizarSalaManus(data.conversaId);
    return { ok: true };
  });
