import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Cópia idêntica de src/lib/ai-guidelines.ts (verificada por teste).
// >>> guidelines
export type AiTone = "formal" | "consultivo" | "direto" | "tecnico";
export type AiResponseFormat = "topicos" | "detalhado";

export interface AiAssistantSettings {
  tone?: string | null;
  response_format?: string | null;
  temperature?: number | string | null;
  forbidden_topics?: string | null;
  fallback_message?: string | null;
}

export const AI_TONE_OPTIONS: { value: AiTone; label: string; instruction: string }[] = [
  { value: "formal", label: "Formal / Corporativo", instruction: "Use linguagem formal e corporativa, sem gírias." },
  { value: "consultivo", label: "Consultivo e Empático", instruction: "Use tom consultivo e empático, reconhecendo a necessidade do cliente." },
  { value: "direto", label: "Direto e Objetivo", instruction: "Seja extremamente direto e objetivo, sem rodeios." },
  { value: "tecnico", label: "Técnico", instruction: "Use linguagem técnica e precisa, citando termos e procedimentos corretos." },
];

export const AI_FORMAT_OPTIONS: { value: AiResponseFormat; label: string; instruction: string }[] = [
  { value: "topicos", label: "Curto, em tópicos (WhatsApp/chat)", instruction: "Responda de forma curta, em no máximo 5 tópicos (ideal para chat/WhatsApp)." },
  { value: "detalhado", label: "Explicativo, passo a passo", instruction: "Responda de forma explicativa, com passo a passo numerado quando houver procedimento." },
];

export const DEFAULT_TEMPERATURE = 0.4;
export const STRICT_TEMPERATURE_MAX = 0.25;

/** Limita a 0..1 (faixa da tela de configuração); valor inválido -> padrão 0,4. */
export function normalizeTemperature(value: unknown): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_TEMPERATURE;
  return Math.min(1, Math.max(0, Math.round(n * 100) / 100));
}

/** Separa a lista livre (uma por linha ou separada por ;) em itens limpos. */
export function parseTopicList(raw: string | null | undefined): string[] {
  return String(raw || "")
    .split(/[\n;]+/)
    .map((s) => s.replace(/^[-•*\s]+/, "").trim())
    .filter(Boolean);
}

export function creativityLabel(t: number): string {
  if (t <= STRICT_TEMPERATURE_MAX) return "Estrito — somente base de conhecimento";
  if (t <= 0.6) return "Equilibrado";
  return "Amplo / flexível";
}

/** Bloco extra de instruções de sistema que aplica o comportamento configurado. */
export function buildAiGuidelines(settings: AiAssistantSettings | null | undefined): string {
  const s = settings || {};
  const lines: string[] = [];
  const tone = AI_TONE_OPTIONS.find((o) => o.value === s.tone) || AI_TONE_OPTIONS[1];
  const format = AI_FORMAT_OPTIONS.find((o) => o.value === s.response_format) || AI_FORMAT_OPTIONS[0];
  lines.push(`- Tom de comunicação: ${tone.instruction}`);
  lines.push(`- Formato: ${format.instruction}`);

  if (normalizeTemperature(s.temperature) <= STRICT_TEMPERATURE_MAX) {
    lines.push("- Atenha-se ESTRITAMENTE à base de conhecimento e aos dados fornecidos. Não faça suposições nem invente informações.");
  }

  const forbidden = parseTopicList(s.forbidden_topics);
  if (forbidden.length > 0) {
    lines.push("- PROIBIDO responder, prometer ou orientar sobre os temas abaixo (mesmo se solicitado):");
    for (const t of forbidden) lines.push(`  • ${t}`);
  }

  const fallback = String(s.fallback_message || "").trim();
  if (fallback) {
    lines.push(`- Quando a informação não estiver na base de conhecimento ou você não tiver certeza, NÃO invente: siga esta conduta — ${fallback}`);
  }

  return `## DIRETRIZES CONFIGURADAS PELA GESTÃO (prioridade máxima):\n${lines.join("\n")}`;
}
// <<< guidelines

// ------------------------------------------------------------------ Anthropic (provedor próprio)
// Chama a Messages API com streaming e devolve o mesmo formato SSE do gateway antigo
// (data: {"choices":[{"delta":{"content":"..."}}]} ... data: [DONE]), para a tela não mudar.
async function chamarAnthropicStream(apiKey: string, model: string, messages: any[]): Promise<Response> {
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
  let entrada = 0;
  let saida = 0;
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
          if (ev.type === "message_start") entrada = ev.message?.usage?.input_tokens ?? 0;
          else if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
            envia(c, { choices: [{ index: 0, delta: { content: ev.delta.text } }] });
          } else if (ev.type === "message_delta") saida = ev.usage?.output_tokens ?? saida;
        } catch (_) { /* ignora linha incompleta */ }
      }
    },
    flush(c) {
      envia(c, { choices: [], usage: { prompt_tokens: entrada, completion_tokens: saida, total_tokens: entrada + saida } });
      c.enqueue(enc.encode("data: [DONE]\n\n"));
    },
  }));
  return new Response(corpo, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const ANTHROPIC_API_KEY = (Deno.env.get("ANTHROPIC_API_KEY") || "").trim();
    if (!ANTHROPIC_API_KEY && !LOVABLE_API_KEY) throw new Error("IA não configurada (ANTHROPIC_API_KEY)");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const { chatMessages, contactPhone, contactName, attendanceStartTime, userMessage, mode, feature } = await req.json();

    // ENFORCE authentication: every caller must present a valid Supabase JWT.
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!token) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    const callerUserId: string | null = userData?.user?.id ?? null;
    if (userError || !callerUserId) {
      return new Response(JSON.stringify({ error: "Token inválido" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch AI config (system prompt / knowledge base / enabled flag)
    const { data: configRows } = await supabase
      .from("ai_assistant_config")
      .select("system_prompt, is_enabled, tone, response_format, temperature, forbidden_topics, fallback_message, suggest_reply_enabled")
      .limit(1);
    const cfg = configRows?.[0] as any;
    if (cfg && cfg.is_enabled === false) {
      return new Response(
        JSON.stringify({ error: "Assistente IA está desativado nas configurações." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const knowledgeBase = cfg?.system_prompt || "";

    // Fetch knowledge docs file names for context
    const { data: knowledgeDocs } = await supabase
      .from("ai_knowledge_docs")
      .select("file_name")
      .limit(20);
    const docsContext = knowledgeDocs && knowledgeDocs.length > 0
      ? "\n\nDocumentos de referência na base de conhecimento: " + knowledgeDocs.map(d => d.file_name).join(", ")
      : "";

    // Fetch previous service tickets for this contact
    let previousTicketsContext = "";
    if (contactPhone) {
      const { data: tickets } = await supabase
        .from("service_tickets")
        .select("attendance_id, contact_name, status, notes, created_at, closed_at, company_id")
        .eq("contact_phone", contactPhone)
        .order("created_at", { ascending: false })
        .limit(10);

      if (tickets && tickets.length > 0) {
        previousTicketsContext = "\n\n## Histórico de atendimentos anteriores deste contato:\n" +
          tickets.map((t, i) => {
            const duration = t.closed_at
              ? `Duração: ${Math.round((new Date(t.closed_at).getTime() - new Date(t.created_at).getTime()) / 60000)} min`
              : "Em andamento";
            return `${i + 1}. [${t.status}] ${t.created_at} — ${duration}\n   Notas: ${t.notes || "Sem notas"}`;
          }).join("\n");
      }
    }

    // Calculate service time
    let serviceTimeContext = "";
    if (attendanceStartTime) {
      const startTime = new Date(attendanceStartTime);
      const now = new Date();
      const diffMinutes = Math.round((now.getTime() - startTime.getTime()) / 60000);
      serviceTimeContext = `\nTempo de atendimento atual: ${diffMinutes} minutos.`;
      if (diffMinutes > 15) {
        serviceTimeContext += " ⚠️ ATENÇÃO: Atendimento já ultrapassou 15 minutos. Oriente o operador a concluir ou escalar.";
      }
    }

    // Build the supervisor system prompt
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

    // Build messages array
    const messages: any[] = [
      { role: "system", content: supervisorPrompt },
    ];

    if (mode === "analyze") {
      messages.push({ role: "user", content: userMessage });
    } else {
      if (chatMessages && chatMessages.length > 0) {
        const chatSummary = chatMessages
          .slice(-30)
          .map((m: any) => `${m.isSentByMe ? "Operador" : "Cliente"}: ${m.text || "[mídia]"}`)
          .join("\n");
        messages.push({
          role: "user",
          content: `Conversa atual:\n${chatSummary}\n\n${userMessage || "Analise a conversa acima e dê instruções diretas ao operador sobre como proceder agora."}`,
        });
      } else if (userMessage) {
        messages.push({ role: "user", content: userMessage });
      }
    }

    const usarAnthropic = !!ANTHROPIC_API_KEY;
    const modelName = usarAnthropic
      ? ((Deno.env.get("IA_MODELO_RAPIDO") || "").trim() || "claude-haiku-5-5")
      : "google/gemini-3-flash-preview";
    const response = usarAnthropic
      ? await chamarAnthropicStream(ANTHROPIC_API_KEY, modelName, messages)
      : await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${LOVABLE_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: modelName,
            messages,
            temperature: normalizeTemperature(cfg?.temperature),
            stream: true,
          }),
        });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Limite de requisições excedido. Tente novamente em alguns instantes." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Créditos de IA esgotados. Adicione créditos nas configurações." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const errorText = await response.text();
      console.error("AI gateway error:", response.status, errorText);
      return new Response(JSON.stringify({ error: "Erro no serviço de IA" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Estimate input tokens (~4 chars/token) for logging fallback
    const inputChars = messages.reduce((acc: number, m: any) => acc + (m.content?.length || 0), 0);
    const estInputTokens = Math.ceil(inputChars / 4);

    // Preço aproximado em USD por token (Claude Haiku ou Gemini Flash no gateway do Lovable)
    const PRICE_IN = (usarAnthropic ? 1 : 0.075) / 1_000_000;
    const PRICE_OUT = (usarAnthropic ? 5 : 0.30) / 1_000_000;

    // Tee the response body so we can count tokens while streaming to client
    const [clientStream, logStream] = response.body!.tee();

    // Background: count output tokens from SSE stream and log usage
    (async () => {
      try {
        const reader = logStream.getReader();
        const decoder = new TextDecoder();
        let outputText = "";
        let usageFromApi: any = null;
        let buf = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buf.indexOf("\n")) !== -1) {
            const line = buf.slice(0, idx).replace(/\r$/, "");
            buf = buf.slice(idx + 1);
            if (!line.startsWith("data: ")) continue;
            const json = line.slice(6).trim();
            if (json === "[DONE]") continue;
            try {
              const parsed = JSON.parse(json);
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) outputText += delta;
              if (parsed.usage) usageFromApi = parsed.usage;
            } catch (_) { /* ignore */ }
          }
        }
        const inputTokens = usageFromApi?.prompt_tokens ?? estInputTokens;
        const outputTokens = usageFromApi?.completion_tokens ?? Math.ceil(outputText.length / 4);
        const totalTokens = usageFromApi?.total_tokens ?? (inputTokens + outputTokens);
        const cost = inputTokens * PRICE_IN + outputTokens * PRICE_OUT;

        await supabase.from("ai_usage_logs").insert({
          user_id: callerUserId,
          feature: feature || mode || "chat",
          model: modelName,
          input_tokens: inputTokens,
          output_tokens: outputTokens,
          total_tokens: totalTokens,
          estimated_cost_usd: cost,
          metadata: { contact_phone: contactPhone || null },
        });
      } catch (err) {
        console.error("usage log error:", err);
      }
    })();

    return new Response(clientStream, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("ai-assistant error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
