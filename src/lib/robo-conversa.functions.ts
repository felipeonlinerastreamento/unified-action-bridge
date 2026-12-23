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
      db.from("bot_auto_reply_settings").select("permite_teste_manual, is_enabled, observe_only, modo_agente, agendamento_ativo").limit(1).maybeSingle(),
      db.from("zapi_chats").select("robo_ativo, robo_ativo_por, robo_ativo_em, bot_state").eq("id", data.chatId).maybeSingle(),
    ]);
    const modoAgente = cfg?.modo_agente === true;
    let pausa = { pausado: false, motivo: null as string | null, resumo: null as string | null };
    if (modoAgente && (chat?.robo_ativo === true || (cfg?.is_enabled === true && cfg?.observe_only !== true))) {
      const { situacaoDoRoboNaConversa } = await import("@/lib/robo-agente.server");
      pausa = await situacaoDoRoboNaConversa(data.chatId);
    }
    return {
      modoAgente,
      agendamentoAtivo: modoAgente && cfg?.agendamento_ativo === true,
      modo: (chat?.bot_state?.agente?.modo ?? "atendimento") as "atendimento" | "agendamento",
      orientacao: (chat?.bot_state?.agente?.orientacao ?? null) as string | null,
      pausado: pausa.pausado,
      motivoPausa: pausa.motivo,
      resumoPausa: pausa.resumo,
      permitido: cfg?.permite_teste_manual === true,
      geral: cfg?.is_enabled === true && cfg?.observe_only !== true,
      ativo: chat?.robo_ativo === true,
      por: chat?.robo_ativo_por ?? null,
      em: chat?.robo_ativo_em ?? null,
    };
  });

export const definirRoboDaConversaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ chatId: z.string().uuid(), ativo: z.boolean(), modo: z.enum(["atendimento", "agendamento"]).optional(), orientacao: z.string().max(1000).optional() }).parse(d))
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
    // Ligar o robô numa conversa já começada: ele assume a partir daqui (responde se o cliente estiver esperando).
    if (data.ativo) {
      const { devolverAoRobo } = await import("@/lib/robo-agente.server");
      const { lerOrientacao } = await import("@/lib/robo-agente");
      await devolverAoRobo(data.chatId, data.modo ?? "atendimento", lerOrientacao(data.orientacao));
    } else {
      const { limparAgente } = await import("@/lib/robo-agente.server");
      await limparAgente(data.chatId);
    }
    return { ok: true };
  });

/** "Devolver ao robô": o operador entrou, resolveu o que precisava e o robô segue a conversa. */
export const devolverAoRoboFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ chatId: z.string().uuid(), orientacao: z.string().max(1000).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    await equipeAtiva(context);
    const { devolverAoRobo } = await import("@/lib/robo-agente.server");
    const { lerOrientacao } = await import("@/lib/robo-agente");
    await devolverAoRobo(data.chatId, undefined, lerOrientacao(data.orientacao));
    return { ok: true };
  });

/** "Eu sigo": o operador fica com a conversa e o robô continua pausado nela. */
export const assumirConversaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ chatId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await equipeAtiva(context);
    const { data: chat } = await db.from("zapi_chats").select("bot_state").eq("id", data.chatId).maybeSingle();
    const bot = (chat?.bot_state ?? {}) as Record<string, any>;
    const agente = { ...(bot.agente ?? {}), pausado: true, chamou_operador: false, motivo: "Operador assumiu a conversa", pausado_em: new Date().toISOString(), pendente_ate: null };
    await db.from("zapi_chats").update({ bot_state: { ...bot, agente }, assigned_to: context.userId }).eq("id", data.chatId);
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

/** "Ensinar o robô": como agir numa situação. Gestão (admin/gestor) aprova na hora; operador fica pendente. */
export const ensinarRoboFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    chatId: z.string().uuid().nullable().optional(),
    situacao: z.string().max(300).nullable().optional(),
    texto: z.string().trim()
      .min(5, "Escreva pelo menos uma frase.")
      .max(8000, "Texto muito longo (máximo 8.000 caracteres). Para um roteiro inteiro, use o campo Instruções para o robô."),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await equipeAtiva(context);
    const { data: papeis } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
    const gestao = ((papeis ?? []) as any[]).some((p) => p.role === "admin" || p.role === "gestor");
    const agora = new Date().toISOString();
    // Empresa do ensinamento: a do canal da conversa (Online quando não há conversa) (23/12).
    let empresa = "Online";
    if (data.chatId) {
      const { data: chat } = await (context.supabase as any).from("zapi_chats").select("channel_id").eq("id", data.chatId).maybeSingle();
      if (chat?.channel_id) {
        const { data: canal } = await (context.supabase as any).from("channels").select("empresa").eq("id", chat.channel_id).maybeSingle();
        empresa = String(canal?.empresa ?? "").trim() || "Online";
      }
    }
    const { error } = await (context.supabase as any).from("bot_agente_ensinos").insert({
      chat_id: data.chatId ?? null,
      empresa,
      situacao: data.situacao ?? null,
      texto: data.texto,
      criado_por: context.userId,
      status: gestao ? "aprovado" : "pendente",
      ...(gestao ? { decidido_por: context.userId, decidido_em: agora } : {}),
    });
    if (error) throw new Error(error.message);
    return { aprovado: gestao };
  });
