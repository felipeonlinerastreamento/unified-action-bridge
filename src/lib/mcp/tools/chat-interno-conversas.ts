import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { resumirConversas, type ConversaInterna, type MensagemInterna } from "../../chat-interno";
import { falha, resposta } from "./permissao";
import { CAMPOS_CONVERSA, clienteChatInterno, conversaDireta, conversaMinha, nomesPorId, pessoaPeloNome } from "./chat-interno-shared";

export default defineTool({
  name: "chat_interno_conversas",
  title: "Chat interno: ler conversas",
  description:
    "Lê o chat interno do Gestão Online (menu Comunicação interna › Chat), só as conversas de que o usuário conectado participa. " +
    "Sem `pessoa` nem `chat_id`: lista as conversas com a última mensagem e quantas ele ainda não leu. " +
    "Com `pessoa` (nome) ou `chat_id`: devolve as últimas mensagens daquela conversa, da mais antiga para a mais nova. " +
    "Só leitura: não marca nada como lido.",
  inputSchema: {
    pessoa: z.string().trim().min(2).max(120).optional().describe("Nome do colega da conversa direta."),
    chat_id: z.string().uuid().optional().describe("Id da conversa (ex.: grupo)."),
    incluir_encerradas: z.boolean().default(false).describe("Na lista, incluir conversas encerradas."),
    limite: z.number().int().min(1).max(100).default(20).describe("Máximo de conversas ou de mensagens."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteChatInterno(ctx);
    if ("error" in c) return falha(c.error);
    const supabase = c.supabase;
    const me = ctx.getUserId();
    if (!me) return falha("Não autenticado");
    const limite = input.limite ?? 20;

    // Uma conversa
    if (input.chat_id || input.pessoa) {
      let conversa: ConversaInterna | null = null;
      let com = "";
      if (input.chat_id) {
        const r = await conversaMinha(supabase, input.chat_id, me);
        if ("error" in r) return falha(r.error);
        conversa = r.conversa;
      } else {
        const p = await pessoaPeloNome(supabase, input.pessoa!);
        if ("error" in p) return falha(p.error);
        com = p.pessoa.name;
        conversa = await conversaDireta(supabase, me, p.pessoa.user_id);
        if (!conversa) return resposta({ com, chat_id: null, mensagens: [], aviso: "Ainda não há conversa com essa pessoa." });
      }
      const { data, error } = await supabase
        .from("operator_chat_messages")
        .select("id, chat_id, sender_user_id, sender_name, body, read_at, created_at")
        .eq("chat_id", conversa!.id)
        .order("created_at", { ascending: false })
        .limit(limite);
      if (error) return falha(error.message);
      const msgs = ((data as MensagemInterna[]) ?? []).slice().reverse();
      return resposta({
        chat_id: conversa!.id,
        com: com || undefined,
        assunto: conversa!.subject ?? null,
        tipo: conversa!.is_group ? "grupo" : "direta",
        encerrada: !!conversa!.closed_at,
        mensagens: msgs.map((m) => ({
          de: m.sender_user_id === me ? "eu" : m.sender_name ?? "?",
          texto: m.body,
          em: m.created_at,
          lida: !!m.read_at,
        })),
      });
    }

    // Lista das conversas do usuário
    const { data: grupos } = await supabase.from("operator_chat_participants").select("chat_id").eq("user_id", me);
    const idsGrupo = [...new Set(((grupos as any[]) ?? []).map((g) => g.chat_id))];
    let filtro = `created_by.eq.${me},recipient_user_id.eq.${me}`;
    if (idsGrupo.length) filtro += `,id.in.(${idsGrupo.join(",")})`;
    let q = supabase
      .from("operator_chats")
      .select(CAMPOS_CONVERSA)
      .or(filtro)
      .order("last_message_at", { ascending: false })
      .limit(limite);
    if (!input.incluir_encerradas) q = q.is("closed_at", null);
    const { data: conversas, error } = await q;
    if (error) return falha(error.message);
    const lista = (conversas as ConversaInterna[]) ?? [];
    if (!lista.length) return resposta({ total: 0, conversas: [] });

    const ids = lista.map((x) => x.id);
    const [{ data: msgs }, { data: parts }] = await Promise.all([
      supabase
        .from("operator_chat_messages")
        .select("chat_id, sender_user_id, sender_name, body, read_at, created_at")
        .in("chat_id", ids)
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase.from("operator_chat_participants").select("chat_id, user_id").in("chat_id", ids),
    ]);
    const participantes: Record<string, string[]> = {};
    for (const p of (parts as any[]) ?? []) (participantes[p.chat_id] ??= []).push(p.user_id);
    const pessoas = new Set<string>();
    for (const x of lista) {
      pessoas.add(x.created_by);
      pessoas.add(x.recipient_user_id);
    }
    for (const l of Object.values(participantes)) l.forEach((u) => pessoas.add(u));
    const nomes = await nomesPorId(supabase, [...pessoas]);
    const resumo = resumirConversas(lista, (msgs as MensagemInterna[]) ?? [], me, nomes, participantes);
    return resposta({ total: resumo.length, conversas: resumo });
  },
});
