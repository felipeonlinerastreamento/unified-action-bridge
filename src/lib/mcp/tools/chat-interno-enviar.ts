import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { conferirMensagem, outroLado, type ConversaInterna } from "../../chat-interno";
import { falha, resposta } from "./permissao";
import { nomeDoUsuario } from "./estoque-shared";
import { clienteChatInterno, conversaDireta, conversaMinha, nomesPorId, pessoaPeloNome } from "./chat-interno-shared";

export default defineTool({
  name: "chat_interno_enviar",
  title: "Chat interno: enviar mensagem",
  description:
    "Envia uma mensagem no chat interno do Gestão Online (menu Comunicação interna › Chat), em nome do usuário conectado, " +
    "para um colega (conversa direta; entra no histórico que já existe com ele) ou numa conversa em grupo de que o usuário participa. " +
    "Funciona em duas etapas. 1) Chame com confirmado = false (padrão) passando `para` (nome) ou `destinatario_id` ou `chat_id`: nada é enviado, " +
    "a resposta traz o destinatário encontrado, o texto e os ids. 2) Mostre ao usuário o nome do destinatário e o texto exato, e só depois que ele " +
    "confirmar chame de novo com confirmado = true e o `destinatario_id` ou `chat_id` da etapa 1 (o nome sozinho não envia). " +
    "Se o nome não bater exato (o usuário costuma falar por áudio), pergunte se é a pessoa sugerida. Não envie mensagens que o usuário não pediu.",
  inputSchema: {
    para: z.string().trim().min(2).max(120).optional().describe("Nome do colega, como o usuário falou (só na etapa 1)."),
    destinatario_id: z.string().uuid().optional().describe("user_id do colega, devolvido na etapa 1."),
    chat_id: z.string().uuid().optional().describe("Conversa existente (ex.: grupo), em vez de um colega."),
    mensagem: z.string().min(1).max(2000).describe("Texto exato a enviar."),
    confirmado: z
      .boolean()
      .default(false)
      .describe("true só depois que o usuário viu o destinatário e o texto e confirmou o envio."),
  },
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: true },
  handler: async (input, ctx) => {
    const c = await clienteChatInterno(ctx);
    if ("error" in c) return falha(c.error);
    const supabase = c.supabase;
    const me = ctx.getUserId();
    if (!me) return falha("Não autenticado");

    const msg = conferirMensagem(input.mensagem);
    if ("erro" in msg) return falha(`${msg.erro} Nada foi enviado.`);
    const confirmado = input.confirmado === true;

    if (!input.chat_id && !input.destinatario_id && !input.para)
      return falha("Diga para quem: `para` (nome), `destinatario_id` ou `chat_id`. Nada foi enviado.");
    if (confirmado && !input.chat_id && !input.destinatario_id)
      return falha("Para enviar, use o destinatario_id ou chat_id devolvido na etapa de conferência. Nada foi enviado.");

    // Quem / onde
    let conversa: ConversaInterna | null = null;
    let destinatarioId: string | null = null;
    let destino = "";
    if (input.chat_id) {
      const r = await conversaMinha(supabase, input.chat_id, me);
      if ("error" in r) return falha(`${r.error} Nada foi enviado.`);
      conversa = r.conversa;
      if (conversa.is_group) {
        const nomes = await nomesPorId(supabase, r.participantes.filter((u) => u !== me));
        destino = `grupo "${conversa.subject ?? "Conversa em grupo"}" (${Object.values(nomes).join(", ") || "sem outros participantes"})`;
      } else {
        destinatarioId = outroLado(conversa, me);
        destino = (destinatarioId && (await nomesPorId(supabase, [destinatarioId]))[destinatarioId]) || "colega";
      }
    } else {
      if (input.destinatario_id) {
        const nomes = await nomesPorId(supabase, [input.destinatario_id]);
        if (!nomes[input.destinatario_id]) return falha("Não achei esse colega. Nada foi enviado.");
        destinatarioId = input.destinatario_id;
        destino = nomes[input.destinatario_id];
      } else {
        const r = await pessoaPeloNome(supabase, input.para!);
        if ("error" in r) return falha(`${r.error} Nada foi enviado.`);
        destinatarioId = r.pessoa.user_id;
        destino = r.pessoa.name;
      }
      if (destinatarioId === me) return falha("Esse é o próprio usuário conectado. Nada foi enviado.");
      conversa = await conversaDireta(supabase, me, destinatarioId);
    }

    const { data: papeis } = await supabase.from("user_roles").select("role").eq("user_id", me);
    const podeAbrirNova = ((papeis as any[]) ?? []).some((p) => p.role === "admin" || p.role === "gestor");

    if (!confirmado) {
      const situacao = conversa
        ? conversa.closed_at
          ? "conversa encerrada; será reaberta com esta mensagem"
          : "entra na conversa que já existe"
        : podeAbrirNova
          ? "conversa nova"
          : "não há conversa com essa pessoa e só admin/gestor abre conversa nova";
      return resposta({
        enviado: false,
        etapa: "conferir com o usuário",
        para: destino,
        destinatario_id: destinatarioId,
        chat_id: conversa?.id ?? null,
        situacao,
        mensagem: msg.texto,
        proximo_passo:
          !conversa && !podeAbrirNova
            ? "Não dá para enviar: peça para a pessoa ou um gestor abrir a conversa primeiro."
            : "Mostre ao usuário o destinatário e o texto. Se ele confirmar, chame de novo com confirmado = true e " +
              (conversa ? `chat_id = ${conversa.id}` : `destinatario_id = ${destinatarioId}`) + ".",
      });
    }

    // Envio confirmado
    const remetente = await nomeDoUsuario(supabase, me);
    if (!conversa) {
      if (!podeAbrirNova) return falha("Não há conversa com essa pessoa e só admin/gestor abre conversa nova. Nada foi enviado.");
      const { data: criada, error } = await supabase
        .from("operator_chats")
        .insert({
          campaign_id: crypto.randomUUID(),
          created_by: me,
          created_by_name: remetente,
          recipient_user_id: destinatarioId,
          subject: "Conversa",
          lock_until_reply: false,
          is_locked: false,
        })
        .select("id, closed_at, is_group, created_by, recipient_user_id")
        .single();
      if (error) return falha(`Não consegui abrir a conversa (${error.message}). Nada foi enviado.`);
      conversa = criada as ConversaInterna;
    } else if (conversa.closed_at) {
      const { error } = await supabase.from("operator_chats").update({ closed_at: null }).eq("id", conversa.id);
      if (error) return falha(`Não consegui reabrir a conversa (${error.message}). Nada foi enviado.`);
    }

    const { data: gravada, error: mErr } = await supabase
      .from("operator_chat_messages")
      .insert({ chat_id: conversa!.id, sender_user_id: me, sender_name: remetente, body: msg.texto })
      .select("id, created_at")
      .single();
    if (mErr) return falha(`Não consegui enviar (${mErr.message}).`);

    return resposta({
      enviado: true,
      para: destino,
      chat_id: conversa!.id,
      mensagem_id: (gravada as any)?.id ?? null,
      enviada_em: (gravada as any)?.created_at ?? null,
      remetente,
      mensagem: msg.texto,
    });
  },
});
