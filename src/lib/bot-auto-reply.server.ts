// Robô de Atendimento — motor de respostas automáticas por assunto.
// Server-only. Chamado pelo webhook da Z-API e pelo scanner público.

import { assinarComoResponsavel } from "@/lib/bot-aprendizado";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { loadZapiChannel, zapiSendText } from "./zapi.server";
import { escolherVariacao } from "./bot-aprendizado";
import { assuntoClaro, ehAssuntoBoleto, respostaBoleto, unificarBoleto } from "./robo-assunto";

export type BotSettings = {
  id: string;
  is_enabled: boolean;
  observe_only: boolean;
  greeting_seconds: number;
  follow_up_minutes: number;
  start_hour: string;
  end_hour: string;
  max_replies_per_chat: number;
  channel_id: string | null;
  skip_when_ticket_open: boolean;
  fallback_enabled?: boolean;
  fallback_text?: string;
  ai_enabled?: boolean;
  ai_min_confidence?: number;
  /** Fase de testes: a gestão permite ligar o robô (respondendo de verdade) em conversas escolhidas. */
  permite_teste_manual?: boolean;
  /** Modo conversa: o robô conduz a conversa inteira (robo-agente.server.ts) em vez do catálogo. */
  modo_agente?: boolean;
  agente_instrucoes?: string | null;
  agente_espera_segundos?: number | null;
  agente_max_respostas?: number | null;
  padrao_escrita?: string | null;
};

/** Teste manual permitido pela gestão? (cache curto, consultado no webhook) */
let _testeCache: { value: boolean; at: number } | null = null;
export async function testeManualPermitido(): Promise<boolean> {
  if (_testeCache && Date.now() - _testeCache.at < 30_000) return _testeCache.value;
  try {
    const { data } = await supabaseAdmin.from("bot_auto_reply_settings").select("permite_teste_manual").limit(1).maybeSingle();
    const value = (data as any)?.permite_teste_manual === true;
    _testeCache = { value, at: Date.now() };
    return value;
  } catch {
    return false;
  }
}

/** Robô ligado manualmente nesta conversa (e permitido pela gestão)? */
async function roboAtivoNaConversa(chatId: string, settings: BotSettings): Promise<boolean> {
  if (!settings.permite_teste_manual) return false;
  const { data } = await supabaseAdmin.from("zapi_chats").select("robo_ativo").eq("id", chatId).maybeSingle();
  return (data as any)?.robo_ativo === true;
}

// Chave geral: quando o Robô de Atendimento está inativo, NENHUMA automação
// de WhatsApp pode enviar mensagem (fora do horário, menu, ociosidade, CSAT).
let _enabledCache: { value: boolean; at: number } | null = null;

export async function isAutoReplyGloballyEnabled(): Promise<boolean> {
  if (_enabledCache && Date.now() - _enabledCache.at < 30_000) return _enabledCache.value;
  try {
    const { data, error } = await supabaseAdmin
      .from("bot_auto_reply_settings")
      .select("is_enabled")
      .limit(1)
      .maybeSingle();
    if (error) return true;
    const value = (data as any)?.is_enabled !== false;
    _enabledCache = { value, at: Date.now() };
    return value;
  } catch {
    return true;
  }
}

let _observeCache: { value: boolean; at: number } | null = null;

/** Modo observação ligado? Vale mesmo com o robô desligado: só classifica e registra, nunca envia. */
export async function isObserveOnlyActive(): Promise<boolean> {
  if (_observeCache && Date.now() - _observeCache.at < 30_000) return _observeCache.value;
  try {
    const { data } = await supabaseAdmin
      .from("bot_auto_reply_settings")
      .select("observe_only")
      .limit(1)
      .maybeSingle();
    const value = (data as any)?.observe_only === true;
    _observeCache = { value, at: Date.now() };
    return value;
  } catch {
    return false;
  }
}

/** Assuntos do catálogo ainda não habilitados, como regras só de classificação (modo observação). */
async function catalogObserveRules(existing: BotRule[]): Promise<BotRule[]> {
  const { CATALOG } = await import("@/lib/bot-catalog");
  const have = new Set(existing.filter((r) => r.is_enabled).map((r) => r.catalog_key).filter(Boolean));
  return CATALOG.filter((c) => !have.has(c.catalog_key)).map((c, i) => ({
    id: `${CATALOG_RULE_PREFIX}${c.catalog_key}`,
    name: c.name,
    is_enabled: true,
    keywords: c.keywords,
    reply_text: c.reply_text,
    reply_text_complete: null,
    required_fields: c.required_fields,
    target_sector: c.target_sector,
    priority: 500 + i,
    from_catalog: true,
    catalog_key: c.catalog_key,
    is_greeting: !!c.is_greeting,
    create_ticket: false,
    ticket_priority: "media",
  }) as BotRule);
}

export const CATALOG_RULE_PREFIX = "catalog:";
export const FALLBACK_RULE_ID = "__fallback__";
export const DEFAULT_FALLBACK_TEXT = "Um momento, por favor, que estou verificando.";

export type BotRule = {
  id: string;
  name: string;
  is_enabled: boolean;
  keywords: string[];
  reply_text: string;
  reply_text_complete?: string | null;
  required_fields: string[];
  target_sector: string | null;
  priority: number;
  from_catalog: boolean;
  catalog_key: string | null;
  is_greeting: boolean;
  create_ticket: boolean;
  ticket_priority: string;
};

export function normalizeText(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function isGroupPhone(phone: string): boolean {
  const raw = String(phone || "");
  if (/-group$/i.test(raw) || /@g\.us$/i.test(raw)) return true;
  const digits = raw.replace(/\D/g, "");
  return digits.length > 15;
}

const PLATE_RE = /\b([A-Z]{3}\s?-?\s?\d[A-Z0-9]\d{2})\b/i;

export function extractPlate(text: string): string | null {
  const m = String(text || "").toUpperCase().match(PLATE_RE);
  if (!m) return null;
  return m[1].replace(/[\s-]/g, "");
}

export function extractPeriod(text: string): string | null {
  const dates = String(text || "").match(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g);
  if (dates && dates.length >= 2) return `${dates[0]} a ${dates[1]}`;
  if (dates && dates.length === 1) return dates[0];
  const rel = String(text || "").match(/\b(hoje|ontem|últimos?\s+\d+\s+dias?|ultimos?\s+\d+\s+dias?|essa semana|este m[eê]s)\b/i);
  return rel ? rel[0] : null;
}

function isValidCpf(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

function isValidCnpj(d: string): boolean {
  if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (weights[i] as number);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

/** Reconhece CPF (11) ou CNPJ (14) na mensagem, com ou sem pontuação. */
export function extractDocument(text: string): string | null {
  const candidates = String(text || "").match(/\d[\d.\-/\s]{9,20}\d/g) || [];
  for (const raw of candidates) {
    const digits = raw.replace(/\D/g, "");
    for (const len of [14, 11]) {
      for (let i = 0; i + len <= digits.length; i++) {
        const slice = digits.slice(i, i + len);
        if (len === 11 && isValidCpf(slice)) return slice;
        if (len === 14 && isValidCnpj(slice)) return slice;
      }
    }
  }
  return null;
}

export const FIELD_LABELS: Record<string, string> = {
  cpf_cnpj: "CPF/CNPJ",
  placa: "placa",
  periodo: "período",
  cidade: "cidade",
  email: "e-mail ou usuário",
};

/** Normaliza rótulos livres para as chaves canônicas de dados exigidos. */
export function canonicalField(field: string): string | null {
  const f = normalizeText(field);
  if (!f) return null;
  if (f.includes("cpf") || f.includes("cnpj") || f.includes("documento")) return "cpf_cnpj";
  if (f.includes("placa")) return "placa";
  if (f.includes("periodo") || f.includes("data")) return "periodo";
  if (f.includes("cidade")) return "cidade";
  if (f.includes("mail") || f.includes("usuario")) return "email";
  return null;
}

/** Extrai da mensagem os dados que o robô sabe reconhecer. */
export function collectFields(text: string): Record<string, string> {
  const collected: Record<string, string> = {};
  const plate = extractPlate(text);
  if (plate) collected.placa = plate;
  const period = extractPeriod(text);
  if (period) collected.periodo = period;
  const doc = extractDocument(text);
  if (doc) collected.cpf_cnpj = doc;
  const email = String(text || "").match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  if (email) collected.email = email[0];
  return collected;
}

/** Quais dados exigidos pela automação ainda não vieram na mensagem. */
export function missingRequiredFields(
  rule: Pick<BotRule, "required_fields">,
  collected: Record<string, string>,
): string[] {
  const keys = (rule.required_fields || [])
    .map(canonicalField)
    .filter((k): k is string => !!k);
  const unique = [...new Set(keys)];
  // Campos que o robô não sabe reconhecer (ex.: cidade) são sempre tratados como faltantes.
  return unique.filter((k) => !collected[k]);
}


const MEDIA_MARKER_RE = /^\[(audio|áudio|imagem|image|video|vídeo|documento|document|arquivo|sticker|figurinha|localizacao|localização|contato)\]$/i;

/** Mensagens de mídia (áudio, imagem, etc.) não têm texto: tratamos como saudação. */
export function isMediaMarker(text: string): boolean {
  return MEDIA_MARKER_RE.test(String(text || "").trim());
}

const ACK_RE = /^\s*(ok|okay|ok!+|sim|certo|blz|beleza?|t[áa]|joia|fechado|entendido|perfeito|show|vlw|valeu|otimo|ótimo)\s*[!.,]*\s*$/i;

/** "Ok", "sim", "certo" etc., sozinhos, não precisam de resposta automática. */
export function isShortAcknowledgment(text: string): boolean {
  return ACK_RE.test(String(text || "").trim());
}


function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Casa a palavra-chave por palavra inteira, evitando disparos em textos longos. */
function keywordHits(norm: string, keyword: string): boolean {
  const nk = normalizeText(keyword);
  if (!nk) return false;
  const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(nk)}([^a-z0-9]|$)`, "i");
  return re.test(norm);
}

/** Todas as automações que casaram com o texto, em ordem de prioridade. */
export function matchRules(text: string, rules: BotRule[]): BotRule[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  if (isMediaMarker(text)) {
    const greeting = rules
      .filter((r) => r.is_enabled && r.is_greeting)
      .sort((a, b) => a.priority - b.priority)[0];
    return greeting ? [greeting] : [];
  }
  const active = rules
    .filter((r) => r.is_enabled)
    .sort((a, b) => a.priority - b.priority || (a.is_greeting ? 1 : 0) - (b.is_greeting ? 1 : 0));
  const specific = active.filter((r) => !r.is_greeting);
  const greetings = active.filter((r) => r.is_greeting);
  const hits: BotRule[] = [];
  for (const r of [...specific, ...greetings]) {
    if ((r.keywords || []).some((k) => keywordHits(norm, k))) hits.push(r);
  }
  return hits;
}

export function matchRule(text: string, rules: BotRule[]): BotRule | null {
  return matchRules(text, rules)[0] || null;
}

/**
 * Detecta mensagens que são "dúvida": textos longos, com vários pedidos,
 * listas ou mais de uma pergunta. Nesses casos o robô não deve disparar o
 * texto de uma automação específica.
 */
export function looksLikeOpenQuestion(text: string): boolean {
  const raw = String(text || "").trim();
  if (!raw || isMediaMarker(raw)) return false;
  if (raw.length > 180) return true;
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 3) return true;
  const bulletItems = raw.match(/(^|\n|\s)([a-e]\)|[-*•]|\d[\).])\s*\S/gi) || [];
  if (bulletItems.length >= 2) return true;
  if ((raw.match(/\?/g) || []).length >= 2) return true;
  return false;
}

/** Mensagem que pede algo/pergunta, mesmo sem casar com automação. */
export function seemsToNeedHelp(text: string): boolean {
  const norm = normalizeText(text);
  if (!norm || isMediaMarker(text)) return false;
  if (norm.length < 4) return false;
  if (/\?/.test(String(text))) return true;
  return /\b(preciso|pode|poderia|consegue|gostaria|quero|como|quando|onde|qual|quais|porque|por que|duvida|ajuda|verificar|confirmar|solicito|informar|atualiza|atualizar|me manda|me envia)\b/.test(
    norm,
  );
}

export type AiClassification = {
  ruleId: string | null;
  ruleName: string | null;
  confidence: number;
  note?: string;
};

/**
 * Usa a IA para escolher qual automação do catálogo responde melhor a mensagem.
 * Só é chamada quando as palavras-chave não resolveram (nada casou ou casou
 * mais de um assunto). Falha em silêncio: sem IA, o robô segue no fallback.
 */
export async function classifyWithAI(
  text: string,
  rules: BotRule[],
): Promise<AiClassification> {
  const { iaChat, iaConfigurada } = await import("@/lib/ia.server");
  const candidates = rules.filter((r) => r.is_enabled);
  if (!iaConfigurada() || candidates.length === 0 || !String(text || "").trim()) {
    return { ruleId: null, ruleName: null, confidence: 0, note: "sem_ia" };
  }
  try {
    const catalog = candidates
      .map(
        (r, i) =>
          `${i + 1}. id=${r.id} | assunto="${r.name}" | exemplos: ${(r.keywords || []).join(", ")}`,
      )
      .join("\n");
    const ia = await iaChat({
      recurso: "robo_catalogo",
        nivel: "rapido",
        modeloLovable: "google/gemini-2.5-flash",
        mensagens: [
          {
            role: "system",
            content:
              "Você classifica mensagens de clientes de uma empresa de rastreamento veicular. " +
              "Escolha, entre os assuntos do catálogo, o único que responde a mensagem. " +
              "Cumprimentos e pedidos vagos de ajuda (ex.: 'oi', 'pode me ajudar?', 'preciso de suporte') " +
              "devem ir para o assunto de saudação/abertura de atendimento do catálogo. " +
              "Entenda a frase inteira: escolha um assunto só quando o cliente PEDE exatamente aquilo. " +
              "Recados e comentários sobre um serviço já combinado (ex.: 'pede para não atrasar', " +
              "'o caminhão voltou da manutenção') não são pedido de agendamento nem de horário: responda id null. " +
              "Responda id null também quando a mensagem tiver vários pedidos distintos ao mesmo tempo " +
              "ou não couber em nenhum assunto. " +
              'Responda SOMENTE JSON: {"id":"<id ou null>","confidence":0.0}\n\nCATÁLOGO:\n' +
              catalog,
          },
          { role: "user", content: String(text).slice(0, 2000) },
        ],
    });
    if (!ia.ok) {
      return { ruleId: null, ruleName: null, confidence: 0, note: `ia_${ia.status}` };
    }
    const content = ia.texto;
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) return { ruleId: null, ruleName: null, confidence: 0, note: "ia_sem_json" };
    const parsed = JSON.parse(m[0]);
    const id = parsed?.id && parsed.id !== "null" ? String(parsed.id) : null;
    const confidence = Math.max(0, Math.min(1, Number(parsed?.confidence) || 0));
    const rule = id ? candidates.find((r) => r.id === id) || null : null;
    return {
      ruleId: rule?.id ?? null,
      ruleName: rule?.name ?? null,
      confidence: rule ? confidence : 0,
    };
  } catch (err) {
    console.error("[bot-auto-reply] classifyWithAI failed", err);
    return { ruleId: null, ruleName: null, confidence: 0, note: "ia_erro" };
  }
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function isWithinBotWindow(settings: BotSettings, now: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
  const cur = hour * 60 + minute;
  const start = hhmmToMinutes(settings.start_hour);
  const end = hhmmToMinutes(settings.end_hour);
  if (start === end) return true;
  if (start < end) return cur >= start && cur < end;
  // janela que cruza a meia-noite
  return cur >= start || cur < end;
}

export async function loadBotSettings(): Promise<BotSettings | null> {
  const { data } = await supabaseAdmin
    .from("bot_auto_reply_settings")
    .select("*")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data as unknown as BotSettings) || null;
}

export async function loadBotRules(): Promise<BotRule[]> {
  const { data } = await supabaseAdmin
    .from("bot_auto_reply_rules")
    .select("*")
    .order("priority", { ascending: true });
  return ((data as unknown as BotRule[]) || []).map((r) => ({
    ...r,
    keywords: r.keywords || [],
    required_fields: r.required_fields || [],
  }));
}

export function renderReply(
  template: string,
  vars: {
    operatorName?: string | null;
    contactName?: string | null;
    collected?: Record<string, string>;
  },
): string {
  const collected = vars.collected || {};
  return escolherVariacao(String(template || "")).replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (key === "operatorName") return vars.operatorName || "nossa equipe";
    if (key === "contactName") return vars.contactName || "";
    if (collected[key]) return collected[key];
    return "";
  });
}

export async function operatorNameFor(chatId: string): Promise<string | null> {
  const { data: chat } = await supabaseAdmin
    .from("zapi_chats")
    .select("assigned_to")
    .eq("id", chatId)
    .maybeSingle();
  const uid = (chat as any)?.assigned_to as string | null;
  if (!uid) return null;
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("name, is_active")
    .eq("user_id", uid)
    .maybeSingle();
  if (!profile || (profile as any).is_active === false) return null;
  return ((profile as any).name as string) || null;
}

export async function assignIfNeeded(chatId: string, sector: string | null): Promise<void> {
  const target = sector || "Atendimento";
  const { data: chat } = await supabaseAdmin
    .from("zapi_chats")
    .select("assigned_to, sector_name")
    .eq("id", chatId)
    .maybeSingle();
  if ((chat as any)?.assigned_to) return;
  let assignedTo: string | null = null;
  try {
    const { data } = await supabaseAdmin.rpc("pick_least_loaded_agent", { _sector: target });
    assignedTo = (data as string | null) || null;
    if (!assignedTo) {
      const { data: anyAgent } = await supabaseAdmin.rpc("pick_least_loaded_agent_any", {
        _sector: target,
      });
      assignedTo = (anyAgent as string | null) || null;
    }
  } catch (err) {
    console.warn("[bot-auto-reply] pick agent failed", err);
  }
  await supabaseAdmin
    .from("zapi_chats")
    .update({ sector_name: target, assigned_to: assignedTo })
    .eq("id", chatId);
}

/**
 * Conta as respostas automáticas já enviadas na "rodada" atual da conversa.
 * A contagem reinicia sempre que um operador humano responde, para que o
 * cliente não fique sem retorno em uma nova dúvida depois do atendimento.
 */
async function repliesSentToChat(chatId: string): Promise<number> {
  const { data: lastHuman } = await supabaseAdmin
    .from("zapi_messages")
    .select("created_at")
    .eq("chat_id", chatId)
    .eq("from_me", true)
    .not("sent_by_user_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let query = supabaseAdmin
    .from("bot_auto_reply_log")
    .select("id", { count: "exact", head: true })
    .eq("chat_id", chatId)
    .eq("outcome", "sent");

  const since = (lastHuman as any)?.created_at as string | undefined;
  if (since) query = query.gt("created_at", since);

  const { count } = await query;
  return count || 0;
}

type PendingState = {
  rule_id: string;
  due_at: number;
  kind: "greeting" | "follow_up";
  incoming_text: string;
  use_complete?: boolean;
  template?: string;
  confidence?: number;
};

export type InboundParams = {
  channelId: string;
  chatId: string;
  phone: string;
  contactName?: string | null;
  incomingText: string;
  messageId?: string | null;
};

/**
 * Avalia uma mensagem recebida. Quando casa com uma automação, agenda a
 * resposta (o envio real acontece no scanner, respeitando a espera).
 * Retorna true quando o robô assumiu a mensagem.
 */
export async function evaluateInboundForAutoReply(params: InboundParams): Promise<boolean> {
  const { channelId, chatId, phone, incomingText } = params;
  try {
    const settings = await loadBotSettings();
    if (!settings) return false;
    // Conversa com o robô ligado manualmente (fase de testes): responde de verdade, mesmo com o
    // restante da empresa em modo escuta.
    const manual = await roboAtivoNaConversa(chatId, settings);
    const observe = !manual && !!settings.observe_only;
    if (!manual && !settings.is_enabled && !observe) return false;
    if (settings.channel_id && settings.channel_id !== channelId) return false;
    if (isGroupPhone(phone)) return false;
    // Na observação o robô registra o dia todo, para formar o histórico de assuntos.
    if (!observe && !isWithinBotWindow(settings)) return false;

    // Modo conversa: o robô lê a conversa inteira e decide (responder, consultar ou chamar o operador).
    if (settings.modo_agente) {
      const { agenteDisponivel, agendarAgente } = await import("@/lib/robo-agente.server");
      if (agenteDisponivel(settings)) {
        await agendarAgente(chatId, settings);
        return !observe;
      }
    }

    const baseRules = await loadBotRules();
    const rules = observe ? [...baseRules, ...(await catalogObserveRules(baseRules))] : baseRules;

    // "Ok", "certo" etc. sozinhos cancelam uma resposta agendada e não geram nova.
    if (isShortAcknowledgment(incomingText)) {
      const { data: chatRow } = await supabaseAdmin
        .from("zapi_chats")
        .select("bot_state")
        .eq("id", chatId)
        .maybeSingle();
      const state = ((chatRow as any)?.bot_state || {}) as Record<string, any>;
      if (state?.auto_reply_pending) {
        const next = { ...state };
        delete next.auto_reply_pending;
        await supabaseAdmin.from("zapi_chats").update({ bot_state: next }).eq("id", chatId);
      }
      return false;
    }

    const isMedia = isMediaMarker(incomingText);
    // As automações de boleto (2ª via, nota fiscal, financeiro) contam como um assunto só.
    const matches = isMedia ? [] : unificarBoleto(matchRules(incomingText, rules));

    const matched = matches[0] || null;
    const fallbackEnabled = settings.fallback_enabled !== false;
    const fallbackText = (settings.fallback_text || DEFAULT_FALLBACK_TEXT).trim();
    const isGreetingMatch = !!matched?.is_greeting;
    const especificas = matches.filter((r) => !r.is_greeting);

    // Dúvida: a palavra-chave não basta para saber o assunto (frase longa, vários
    // assuntos casados) ou nada casou mas o cliente claramente pediu algo.
    const openQuestion = looksLikeOpenQuestion(incomingText);
    const ambiguous = !isGreetingMatch && !!matched && (openQuestion || !assuntoClaro(incomingText, especificas));
    const unmatchedButAsking = !matched && (openQuestion || seemsToNeedHelp(incomingText));

    // A IA entra quando as palavras-chave não resolveram: nada casou, casou só
    // a saudação genérica, ou o assunto não está claro. Com palavra-chave, ela só
    // confirma entre os assuntos que casaram (consulta curta).
    let aiPicked: BotRule | null = null;
    let aiConfidence = 0;
    const needsAI =
      settings.ai_enabled !== false &&
      (!matched || isGreetingMatch || ambiguous) &&
      !isMedia;
    if (needsAI) {
      const ai = await classifyWithAI(incomingText, ambiguous ? especificas : rules);
      const minConf = Number(settings.ai_min_confidence ?? 0.6);
      if (ai.ruleId && ai.confidence >= minConf) {
        aiPicked = rules.find((r) => r.id === ai.ruleId) || null;
        aiConfidence = ai.confidence;
      }
    }

    // Foto, vídeo, áudio ou anexo: o robô só avisa que está verificando.
    const useFallback =
      !aiPicked &&
      fallbackEnabled &&
      !!fallbackText &&
      (isMedia || ambiguous || unmatchedButAsking);


    // Assunto não confirmado e sem resposta de espera: melhor não responder do que responder fora de contexto.
    if ((!matched || ambiguous) && !aiPicked && !useFallback) {
      await supabaseAdmin.from("bot_auto_reply_log").insert({
        chat_id: chatId,
        channel_id: channelId,
        message_id: null,
        incoming_text: incomingText,
        outcome: "unmatched",
      });
      return false;
    }

    const fallbackRule: BotRule = {
      id: FALLBACK_RULE_ID,
      name: "Dúvida (resposta padrão)",
      is_enabled: true,
      keywords: [],
      reply_text: fallbackText,
      reply_text_complete: null,
      required_fields: [],
      target_sector: matched?.target_sector || null,
      priority: 999,
      from_catalog: false,
      catalog_key: null,
      is_greeting: false,
      create_ticket: false,
      ticket_priority: "media",
    };

    let rule: BotRule = aiPicked || (useFallback ? fallbackRule : (matched as BotRule));
    // Boleto: um texto só; com cliente cadastrado pelo telefone não pede nada que o cadastro já tem.
    if (rule.id !== FALLBACK_RULE_ID && ehAssuntoBoleto(rule)) {
      const { identificarCliente } = await import("@/lib/robo-agente.server");
      const cliente = await identificarCliente(phone).catch(() => null);
      rule = {
        ...rule,
        reply_text: respostaBoleto(!!cliente, !!collectFields(incomingText).cpf_cnpj),
        reply_text_complete: null,
        required_fields: [],
      };
    }
    // rule_id é uuid no log: a resposta de dúvida não tem automação.
    const logRuleId: string | null =
      rule.id === FALLBACK_RULE_ID || rule.id.startsWith(CATALOG_RULE_PREFIX) ? null : rule.id;

    // Modo observação: classifica e registra antes de qualquer outra regra; não atribui nem envia.
    if (observe) {
      const collectedObs = collectFields(incomingText);
      const missingObs = missingRequiredFields(rule, collectedObs);
      const completeObs = (rule.required_fields || []).length > 0 && missingObs.length === 0;
      const templateObs = completeObs ? (rule.reply_text_complete || rule.reply_text) : rule.reply_text;
      const operatorName = await operatorNameFor(chatId);
      await supabaseAdmin.from("bot_auto_reply_log").insert({
        chat_id: chatId,
        channel_id: channelId,
        rule_id: logRuleId,
        rule_name: rule.name,
        incoming_text: incomingText,
        detected_intent: rule.name,
        confidence: aiConfidence || null,
        collected_data: collectedObs,
        reply_text: assinarComoResponsavel(renderReply(templateObs, { operatorName, contactName: params.contactName, collected: collectedObs }), operatorName),
        outcome: "simulated",
      });
      return false;
    }

    if (settings.skip_when_ticket_open) {
      const { data: chat } = await supabaseAdmin
        .from("zapi_chats")
        .select("phone_normalized")
        .eq("id", chatId)
        .maybeSingle();
      const normPhone = (chat as any)?.phone_normalized as string | null;
      if (normPhone) {
        const { count } = await supabaseAdmin
          .from("service_tickets")
          .select("id", { count: "exact", head: true })
          .eq("contact_phone", normPhone)
          .in("status", ["aberto", "em_andamento", "reaberto"]);
        if ((count || 0) > 0) {
          await supabaseAdmin.from("bot_auto_reply_log").insert({
            chat_id: chatId,
            channel_id: channelId,
            rule_id: logRuleId,
            rule_name: rule.name,
            incoming_text: incomingText,
            outcome: "skipped_ticket_open",
          });
          return false;
        }
      }
    }

    const alreadySent = await repliesSentToChat(chatId);
    if (alreadySent >= settings.max_replies_per_chat) {
      // Assunto novo (outra automação) ainda merece uma resposta.
      const { data: sentRules } = await supabaseAdmin
        .from("bot_auto_reply_log")
        .select("rule_id, rule_name")
        .eq("chat_id", chatId)
        .eq("outcome", "sent")
        .limit(50);
      const usedRules = new Set(
        (sentRules || []).map((r: any) => r.rule_id || r.rule_name),
      );
      if (usedRules.has(useFallback ? rule.name : rule.id)) {
        await supabaseAdmin.from("bot_auto_reply_log").insert({
          chat_id: chatId,
          channel_id: channelId,
          rule_id: logRuleId,
          rule_name: rule.name,
          incoming_text: incomingText,
          outcome: "skipped_limit",
        });
        return false;
      }
    }

    await assignIfNeeded(chatId, rule.target_sector);

    const collected = collectFields(incomingText);
    const missing = missingRequiredFields(rule, collected);
    const dataComplete = (rule.required_fields || []).length > 0 && missing.length === 0;
    let template = dataComplete ? (rule.reply_text_complete || "") : rule.reply_text;
    if (!dataComplete && missing.length > 0) {
      // Já veio parte dos dados: confirma o que chegou e pede só o que falta.
      const got = Object.keys(collected).filter((k) => !missing.includes(k) && FIELD_LABELS[k]);
      if (got.length > 0) {
        const gotText = got.map((k) => `${FIELD_LABELS[k]} ${collected[k]}`).join(", ");
        const missText = missing.map((k) => FIELD_LABELS[k] || k).join(" e ");
        template = `Já anotei ${gotText}. Para seguir, me informe também ${missText}, por favor.`;
      }
    }


    // Guarda o que já foi coletado, mesmo quando não há resposta a enviar.
    const { data: chatRow } = await supabaseAdmin
      .from("zapi_chats")
      .select("bot_state")
      .eq("id", chatId)
      .maybeSingle();
    const state = ((chatRow as any)?.bot_state || {}) as Record<string, unknown>;

    if (dataComplete && !template.trim()) {
      // Cliente já mandou tudo e não há texto de confirmação: não repete o pedido.
      await supabaseAdmin
        .from("zapi_chats")
        .update({ bot_state: { ...state, auto_reply_collected: collected } })
        .eq("id", chatId);
      await supabaseAdmin.from("bot_auto_reply_log").insert({
        chat_id: chatId,
        channel_id: channelId,
        rule_id: logRuleId,
        rule_name: rule.name,
        incoming_text: incomingText,
        detected_intent: rule.name,
        collected_data: collected,
        outcome: "skipped_data_complete",
      });
      return false;
    }

    // Agenda o envio: o scanner despacha depois da espera configurada.
    const pending: PendingState = {
      rule_id: rule.id,
      due_at: Date.now() + Math.max(0, settings.greeting_seconds) * 1000,
      kind: "greeting",
      incoming_text: incomingText,
      use_complete: dataComplete,
      template,
      confidence: aiConfidence || undefined,
    };
    await supabaseAdmin
      .from("zapi_chats")
      .update({ bot_state: { ...state, auto_reply_pending: pending, auto_reply_collected: collected } })
      .eq("id", chatId);
    return true;
  } catch (err) {
    console.error("[bot-auto-reply] evaluate failed", err);
    return false;
  }
}

/** Despacha as respostas agendadas que já venceram. Usado pelo scanner público. */
export async function dispatchDueAutoReplies(): Promise<{ sent: number; skipped: number }> {
  let sent = 0;
  let skipped = 0;
  const settings = await loadBotSettings();
  if (!settings) return { sent, skipped };
  if (settings.modo_agente) {
    const { processarAgentesPendentes } = await import("@/lib/robo-agente.server");
    sent += await processarAgentesPendentes().catch((e) => { console.error("[bot-auto-reply] agente", e); return 0; });
  }
  const geral = settings.is_enabled && !settings.observe_only;
  // Fora do modo geral, só despacha nas conversas ligadas manualmente (fase de testes).
  if (!geral && !settings.permite_teste_manual) return { sent, skipped };

  let consulta = supabaseAdmin
    .from("zapi_chats")
    .select("id, channel_id, phone, contact_name, bot_state, assigned_to")
    .not("bot_state->auto_reply_pending", "is", null);
  if (!geral) consulta = consulta.eq("robo_ativo" as any, true);
  const { data: chats } = await consulta.limit(100);

  const rules = await loadBotRules();

  for (const chat of (chats as any[]) || []) {
    const state = (chat.bot_state || {}) as Record<string, any>;
    const pending = state.auto_reply_pending as PendingState | undefined;
    if (!pending) continue;
    if (Date.now() < Number(pending.due_at || 0)) continue;

    const clearPending = async () => {
      const next = { ...state };
      delete next.auto_reply_pending;
      await supabaseAdmin.from("zapi_chats").update({ bot_state: next }).eq("id", chat.id);
    };

    try {
      // Cancela se o operador já respondeu depois da mensagem do cliente
      const { data: lastMsg } = await supabaseAdmin
        .from("zapi_messages")
        .select("from_me")
        .eq("chat_id", chat.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if ((lastMsg as any)?.from_me) {
        await clearPending();
        skipped++;
        continue;
      }

      const isFallback = pending.rule_id === FALLBACK_RULE_ID;
      const rule = isFallback ? null : rules.find((r) => r.id === pending.rule_id);
      if (!isFallback && (!rule || !rule.is_enabled)) {
        await clearPending();
        skipped++;
        continue;
      }
      const ruleName = isFallback ? "Dúvida (resposta padrão)" : rule!.name;

      const operatorName = await operatorNameFor(chat.id);
      const collected = (state.auto_reply_collected || {}) as Record<string, string>;
      const template =
        pending.template ||
        (isFallback
          ? settings.fallback_text || DEFAULT_FALLBACK_TEXT
          : pending.use_complete
            ? rule!.reply_text_complete || ""
            : rule!.reply_text);
      const text = assinarComoResponsavel(renderReply(template, {
        operatorName,
        contactName: chat.contact_name,
        collected,
      }), operatorName);
      if (!text.trim()) {
        await clearPending();
        skipped++;
        continue;
      }

      const creds = await loadZapiChannel(supabaseAdmin, chat.channel_id);
      const sendRes: any = await zapiSendText(creds, chat.phone, text);
      // Guarda o id da Z-API para que o eco do webhook não duplique a mensagem.
      const sentId = sendRes?.messageId || sendRes?.id || sendRes?.zaapId || null;
      await supabaseAdmin.from("zapi_messages").insert({
        chat_id: chat.id,
        zapi_message_id: sentId,
        from_me: true,
        is_bot_message: true,
        text,
        status: "sent",
      });
      await supabaseAdmin.from("bot_auto_reply_log").insert({
        chat_id: chat.id,
        channel_id: chat.channel_id,
        rule_id: isFallback ? null : rule!.id,
        rule_name: ruleName,
        incoming_text: pending.incoming_text,
        detected_intent: ruleName,
        confidence: pending.confidence ?? null,
        collected_data: state.auto_reply_collected || {},
        reply_text: text,
        outcome: "sent",
      });
      await clearPending();
      sent++;
    } catch (err) {
      console.error("[bot-auto-reply] dispatch failed for chat", chat.id, err);
      await clearPending();
      skipped++;
    }
  }

  return { sent, skipped };
}
