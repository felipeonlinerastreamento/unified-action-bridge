import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = supabaseAdmin as any;

async function equipeAtiva(context: any) {
  const { data } = await context.supabase.from("profiles").select("is_active").eq("user_id", context.userId).maybeSingle();
  if (data && data.is_active === false) throw new Error("Usuário inativo.");
}

/** Situação do robô na conversa (botão "Habilitar robô" no topo do chat). */
export const roboDaConversaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ chatId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await equipeAtiva(context);
    const [{ data: cfg }, { data: chat }] = await Promise.all([
      db.from("bot_auto_reply_settings").select("permite_teste_manual, is_enabled, observe_only").limit(1).maybeSingle(),
      db.from("zapi_chats").select("robo_ativo, robo_ativo_por, robo_ativo_em").eq("id", data.chatId).maybeSingle(),
    ]);
    return {
      permitido: cfg?.permite_teste_manual === true,
      geral: cfg?.is_enabled === true && cfg?.observe_only !== true,
      ativo: chat?.robo_ativo === true,
      por: chat?.robo_ativo_por ?? null,
      em: chat?.robo_ativo_em ?? null,
    };
  });

export const definirRoboDaConversaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ chatId: z.string().uuid(), ativo: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await equipeAtiva(context);
    if (data.ativo) {
      const { data: cfg } = await db.from("bot_auto_reply_settings").select("permite_teste_manual").limit(1).maybeSingle();
      if (cfg?.permite_teste_manual !== true) throw new Error("O teste manual do robô está desligado em Configurações › Robô de atendimento.");
    }
    const { error } = await db.from("zapi_chats").update({
      robo_ativo: data.ativo,
      robo_ativo_por: data.ativo ? context.userId : null,
      robo_ativo_em: data.ativo ? new Date().toISOString() : null,
    }).eq("id", data.chatId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Conversas com o robô ligado manualmente (lista na configuração do robô). */
export const conversasComRoboFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await equipeAtiva(context);
    const { data } = await db.from("zapi_chats").select("id, contact_name, phone, robo_ativo_por, robo_ativo_em, status")
      .eq("robo_ativo", true).order("robo_ativo_em", { ascending: false }).limit(200);
    return (data ?? []) as any[];
  });

/** Transcreve um áudio já recebido (botão "Transcrever" embaixo do áudio no chat). */
export const transcreverMensagemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ messageId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await equipeAtiva(context);
    // Lê pelo cliente do usuário: o RLS garante que ele pode ver essa conversa.
    const { data: msg } = await context.supabase.from("zapi_messages")
      .select("id, media_url, media_type, transcricao").eq("id", data.messageId).maybeSingle();
    if (!msg) throw new Error("Mensagem não encontrada.");
    if ((msg as any).media_type !== "audio") throw new Error("Essa mensagem não é um áudio.");
    if ((msg as any).transcricao) return { texto: (msg as any).transcricao as string };
    const { transcreverAudioDetalhe } = await import("@/lib/transcricao.server");
    const r = await transcreverAudioDetalhe((msg as any).media_url);
    if (!r.texto) throw new Error(r.erro ?? "Não foi possível transcrever.");
    await db.from("zapi_messages").update({ transcricao: r.texto }).eq("id", data.messageId);
    return { texto: r.texto };
  });
