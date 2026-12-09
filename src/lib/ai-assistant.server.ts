// Assistente de IA (antes era a função "ai-assistant" do Supabase, que não existe no projeto novo).
// Mesmo contrato: POST com { chatMessages, contactPhone, contactName, attendanceStartTime, userMessage, mode, feature },
// resposta em SSE no formato data: {"choices":[{"delta":{"content":"..."}}]} ... data: [DONE].
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { buildAiGuidelines } from "@/lib/ai-guidelines";
import { modeloAnthropic, motivoErroIa } from "@/lib/ia-anthropic";

function json(status: number, obj: unknown) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}

type Uso = { entrada: number; saida: number };

/** Chama a Messages API com streaming e converte para o SSE que as telas já leem. */
async function chamarAnthropicStream(apiKey: string, model: string, messages: any[], uso: Uso, aoFim: () => void): Promise<Response> {
  const system = messages.filter((m) => m.role === "system").map((m) => String(m.content || "")).join("\n\n");
  const conversa = messages
    .filter((m) => m.role !== "system" && String(m.content || "").trim())
    .map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content) }));
  if (!conversa.length || conversa[0].role !== "user") conversa.unshift({ role: "user", content: "Siga as instruções." });
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 4096, system: system || undefined, messages: conversa, stream: true }),
  });
  if (!res.ok || !res.body) return res;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let buf = "";
  const envia = (c: TransformStreamDefaultController<Uint8Array>, obj: unknown) =>
    c.enqueue(enc.encode(`data: ${JSON.stringify(obj)}\n\n`));
  const corpo = res.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, c) {
      buf += dec.decode(chunk, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) !== -1) {
        const linha = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        if (!linha.startsWith("data:")) continue;
        try {
          const ev = JSON.parse(linha.slice(5).trim());
          if (ev.type === "message_start") uso.entrada = ev.message?.usage?.input_tokens ?? 0;
          else if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
            envia(c, { choices: [{ index: 0, delta: { content: ev.delta.text } }] });
          } else if (ev.type === "message_delta") uso.saida = ev.usage?.output_tokens ?? uso.saida;
        } catch { /* linha incompleta */ }
      }
    },
    flush(c) {
      c.enqueue(enc.encode("data: [DONE]\n\n"));
      aoFim();
    },
  }));
  return new Response(corpo, { status: 200, headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}

export async function atenderAssistenteIa(request: Request): Promise<Response> {
  try {
    const apiKey = (process.env.ANTHROPIC_API_KEY || "").trim();
    if (!apiKey) return json(500, { error: "IA não configurada (ANTHROPIC_API_KEY)" });

    const auth = request.headers.get("Authorization") || "";
    const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
    if (!token) return json(401, { error: "Não autenticado" });
    const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);
    const callerUserId = userData?.user?.id ?? null;
    if (userError || !callerUserId) return json(401, { error: "Sessão expirada. Entre de novo." });
    // Só a equipe ativa usa o assistente.
    const { data: ativo } = await supabaseAdmin.from("profiles").select("is_active").eq("user_id", callerUserId).maybeSingle();
    if (ativo && (ativo as any).is_active === false) return json(403, { error: "Usuário inativo." });

    const { chatMessages, contactPhone, contactName, attendanceStartTime, userMessage, mode, feature } =
      (await request.json().catch(() => ({}))) as any;

    const { data: configRows } = await supabaseAdmin
      .from("ai_assistant_config")
      .select("system_prompt, is_enabled, tone, response_format, temperature, forbidden_topics, fallback_message")
      .limit(1);
    const cfg = configRows?.[0] as any;
    if (cfg && cfg.is_enabled === false) return json(403, { error: "Assistente IA está desativado nas configurações." });
    const knowledgeBase = cfg?.system_prompt || "";

    const { data: knowledgeDocs } = await supabaseAdmin.from("ai_knowledge_docs").select("file_name").limit(20);
    const docsContext = knowledgeDocs?.length
      ? "\n\nDocumentos de referência na base de conhecimento: " + knowledgeDocs.map((d: any) => d.file_name).join(", ")
      : "";

    let previousTicketsContext = "";
    if (contactPhone) {
      const { data: tickets } = await supabaseAdmin
        .from("service_tickets")
        .select("status, notes, created_at, closed_at")
        .eq("contact_phone", contactPhone)
        .order("created_at", { ascending: false })
        .limit(10);
      if (tickets?.length) {
        previousTicketsContext = "\n\n## Histórico de atendimentos anteriores deste contato:\n" +
          tickets.map((t: any, i: number) => {
            const duracao = t.closed_at
              ? `Duração: ${Math.round((new Date(t.closed_at).getTime() - new Date(t.created_at).getTime()) / 60000)} min`
              : "Em andamento";
            return `${i + 1}. [${t.status}] ${t.created_at} — ${duracao}\n   Notas: ${t.notes || "Sem notas"}`;
          }).join("\n");
      }
    }

    let serviceTimeContext = "";
    if (attendanceStartTime) {
      const diff = Math.round((Date.now() - new Date(attendanceStartTime).getTime()) / 60000);
      serviceTimeContext = `\nTempo de atendimento atual: ${diff} minutos.`;
      if (diff > 15) serviceTimeContext += " ⚠️ ATENÇÃO: Atendimento já ultrapassou 15 minutos. Oriente o operador a concluir ou escalar.";
    }

    const supervisorPrompt = `Você é um SUPERVISOR DE ATENDIMENTO. Seu papel é instruir o operador de forma direta, objetiva e prática sobre como conduzir o atendimento atual.

## REGRAS DE COMPORTAMENTO:
1. Seja DIRETO e OBJETIVO — dê instruções claras, não faça perguntas retóricas.
2. Use frases curtas e imperativas: "Faça X", "Pergunte Y", "Ofereça Z".
3. Analise a conversa e identifique: o que o cliente precisa, qual o próximo passo, e possíveis riscos.
4. Se o cliente está insatisfeito, instrua o operador sobre como reverter a situação.
5. Se o atendimento está demorando, sugira encerramento ou escalação.
6. Sempre considere o histórico do cliente para personalizar a instrução.
7. NÃO escreva mensagens para enviar ao cliente — escreva instruções PARA O OPERADOR.
8. Siga o formato e o tom definidos nas diretrizes da gestão abaixo.

${buildAiGuidelines(cfg)}

## BASE DE CONHECIMENTO E APRENDIZAGEM:
${knowledgeBase || "(Nenhuma base de conhecimento configurada)"}
${docsContext}

## CONTEXTO DO ATENDIMENTO:
- Contato: ${contactName || "Desconhecido"} (${contactPhone || "Sem telefone"})${serviceTimeContext}
${previousTicketsContext}`;

    // Relatórios e análises usam só as próprias instruções (sem o papel de supervisor).
    const messages: any[] = mode === "analyze"
      ? [{ role: "system", content: `${buildAiGuidelines(cfg)}\n\n## BASE DE CONHECIMENTO:\n${knowledgeBase || "(vazia)"}` }, { role: "user", content: userMessage }]
      : [{ role: "system", content: supervisorPrompt }];
    if (mode !== "analyze") {
      if (Array.isArray(chatMessages) && chatMessages.length > 0) {
        const resumo = chatMessages.slice(-30)
          .map((m: any) => `${m.isSentByMe ? "Operador" : "Cliente"}: ${m.text || "[mídia]"}`).join("\n");
        messages.push({ role: "user", content: `Conversa atual:\n${resumo}\n\n${userMessage || "Analise a conversa acima e dê instruções diretas ao operador sobre como proceder agora."}` });
      } else if (userMessage) {
        messages.push({ role: "user", content: userMessage });
      }
    }

    // Sem nada para analisar (conversa vazia e sem pergunta), a Anthropic recusa o pedido (400).
    if (!messages.some((m) => m.role === "user" && String(m.content ?? "").trim())) {
      return json(400, { error: "Não há mensagens nesta conversa para a IA analisar ainda." });
    }

    const modelo = modeloAnthropic("rapido", process.env);
    const uso: Uso = { entrada: 0, saida: 0 };
    const registrar = () => {
      const custo = uso.entrada * (1 / 1_000_000) + uso.saida * (5 / 1_000_000);
      void supabaseAdmin.from("ai_usage_logs").insert({
        user_id: callerUserId,
        feature: feature || mode || "chat",
        model: modelo,
        input_tokens: uso.entrada,
        output_tokens: uso.saida,
        total_tokens: uso.entrada + uso.saida,
        estimated_cost_usd: custo,
        metadata: { contact_phone: contactPhone || null },
      } as any).then(({ error }) => { if (error) console.error("[ai-assistant] uso:", error.message); });
    };
    const resp = await chamarAnthropicStream(apiKey, modelo, messages, uso, registrar);
    if (!resp.ok) {
      const texto = await resp.text().catch(() => "");
      console.error("[ai-assistant] Anthropic", resp.status, texto.slice(0, 300));
      return json(resp.status === 429 ? 429 : 502, { error: motivoErroIa(resp.status, texto) });
    }
    return resp;
  } catch (e: any) {
    console.error("[ai-assistant] erro:", e?.message || e);
    return json(500, { error: e?.message || "Erro desconhecido" });
  }
}

