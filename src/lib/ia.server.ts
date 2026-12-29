/**
 * Ponto único de chamada de IA no servidor.
 * Provedor: Anthropic (ANTHROPIC_API_KEY) quando configurado; senão o gateway do Lovable
 * (LOVABLE_API_KEY), para o sistema seguir funcionando igual enquanto estiver no Lovable.
 * Modelos Claude: IA_MODELO_RAPIDO / IA_MODELO_FORTE (padrões em ia-anthropic.ts).
 */
import {
  corpoAnthropic,
  escolherProvedor,
  modeloAnthropic,
  temperaturaLovable,
  textoDaRespostaAnthropic,
  type IaPedido,
  type IaResposta,
} from "@/lib/ia-anthropic";

import { iaBloqueadaPeloLimite, registrarUsoIa } from "@/lib/custos-ia.server";
import { ERRO_LIMITE_IA } from "@/lib/custos-sistema";

export type { IaPedido, IaResposta, IaMensagem } from "@/lib/ia-anthropic";

const LOVABLE_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MODELO_LOVABLE_PADRAO = "google/gemini-2.5-flash";

export function iaConfigurada(): boolean {
  return escolherProvedor(process.env) !== null;
}

export async function iaChat(pedido: IaPedido): Promise<IaResposta> {
  const provedor = escolherProvedor(process.env);
  if (provedor && (await iaBloqueadaPeloLimite())) {
    return { ok: false, status: 429, texto: "", modelo: "", provedor, entrada: 0, saida: 0, erro: ERRO_LIMITE_IA };
  }
  if (provedor === "anthropic") return registrar(pedido, await chamarAnthropic(pedido));
  if (provedor === "lovable") return registrar(pedido, await chamarLovable(pedido));
  return {
    ok: false, status: 0, texto: "", modelo: "", provedor: "anthropic", entrada: 0, saida: 0,
    erro: "IA não configurada no servidor (ANTHROPIC_API_KEY).",
  };
}

/** Grava o uso de toda resposta com tokens (inclusive as que vieram com erro depois de cobradas). */
function registrar(pedido: IaPedido, r: IaResposta): IaResposta {
  if (r.entrada > 0 || r.saida > 0) {
    void registrarUsoIa({ recurso: pedido.recurso, modelo: r.modelo, provedor: r.provedor, entrada: r.entrada, saida: r.saida });
  }
  return r;
}

async function chamarAnthropic(pedido: IaPedido): Promise<IaResposta> {
  const modelo = modeloAnthropic(pedido.nivel, process.env);
  const base: IaResposta = { ok: false, status: 0, texto: "", modelo, provedor: "anthropic", entrada: 0, saida: 0 };
  try {
    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "x-api-key": String(process.env.ANTHROPIC_API_KEY).trim(),
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify(corpoAnthropic(pedido, modelo)),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ...base, status: res.status, erro: json?.error?.message || `Erro ${res.status} na IA` };
    }
    return {
      ...base,
      ok: true,
      status: res.status,
      texto: textoDaRespostaAnthropic(json),
      entrada: Number(json?.usage?.input_tokens ?? 0),
      saida: Number(json?.usage?.output_tokens ?? 0),
    };
  } catch (e) {
    return { ...base, erro: e instanceof Error ? e.message : String(e) };
  }
}

async function chamarLovable(pedido: IaPedido): Promise<IaResposta> {
  const modelo = pedido.modeloLovable || MODELO_LOVABLE_PADRAO;
  const base: IaResposta = { ok: false, status: 0, texto: "", modelo, provedor: "lovable", entrada: 0, saida: 0 };
  try {
    const corpo: Record<string, unknown> = { model: modelo, messages: pedido.mensagens };
    if (pedido.json) corpo.response_format = { type: "json_object" };
    const t = temperaturaLovable(pedido.temperatura);
    if (t != null) corpo.temperature = t;
    if (pedido.maxTokens) corpo.max_tokens = pedido.maxTokens;
    const res = await fetch(LOVABLE_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${String(process.env.LOVABLE_API_KEY).trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) return { ...base, status: res.status, erro: json?.error?.message || `Erro ${res.status} na IA` };
    return {
      ...base,
      ok: true,
      status: res.status,
      texto: String(json?.choices?.[0]?.message?.content ?? ""),
      entrada: Number(json?.usage?.prompt_tokens ?? 0),
      saida: Number(json?.usage?.completion_tokens ?? 0),
    };
  } catch (e) {
    return { ...base, erro: e instanceof Error ? e.message : String(e) };
  }
}

/** Atalho para instruções + texto de entrada; lança erro se a IA falhar (como o antigo generateResponse). */
export async function iaTexto(p: {
  nivel: IaPedido["nivel"];
  modeloLovable?: string;
  recurso?: string;
  instrucoes: string;
  entrada: string;
  maxTokens?: number;
}): Promise<string> {
  if (escolherProvedor(process.env) === "lovable" && p.modeloLovable) {
    if (await iaBloqueadaPeloLimite()) throw new Error(ERRO_LIMITE_IA);
    // Mantém exatamente a chamada antiga enquanto o sistema roda no Lovable.
    const { generateResponse } = await import("@lovable.dev/ai-gateway");
    const resp: any = await generateResponse({ model: p.modeloLovable as any, instructions: p.instrucoes, input: p.entrada });
    let texto = "";
    for (const item of resp.output ?? []) {
      if (item.type !== "message") continue;
      for (const c of item.content) if (c.type === "output_text") texto += c.text;
    }
    const uso = resp?.usage ?? {};
    void registrarUsoIa({
      recurso: p.recurso, modelo: p.modeloLovable, provedor: "lovable",
      entrada: Number(uso.input_tokens ?? uso.prompt_tokens ?? 0), saida: Number(uso.output_tokens ?? uso.completion_tokens ?? 0),
    });
    return texto;
  }
  const r = await iaChat({
    nivel: p.nivel,
    modeloLovable: p.modeloLovable,
    recurso: p.recurso,
    maxTokens: p.maxTokens,
    mensagens: [
      { role: "system", content: p.instrucoes },
      { role: "user", content: p.entrada },
    ],
  });
  if (!r.ok) throw new Error(r.erro || `Erro ${r.status} na IA`);
  return r.texto;
}

/**
 * Chamada com ferramentas (tool use) na Messages API da Anthropic. Só existe com ANTHROPIC_API_KEY:
 * quem usa (robô em modo conversa) volta ao comportamento antigo quando ela não está configurada.
 */
export function iaFerramentasDisponivel(): boolean {
  return escolherProvedor(process.env) === "anthropic";
}

export async function iaComFerramentas(corpo: {
  nivel: "rapido" | "forte";
  system: string;
  messages: any[];
  tools: any[];
  toolChoice?: any;
  maxTokens?: number;
  recurso?: string;
  /** Modelo exato (ex.: Opus nas salas da Revisão de materiais); sem ele, o do nível. */
  modelo?: string;
}): Promise<{ ok: boolean; json: any; erro?: string }> {
  if (!iaFerramentasDisponivel()) return { ok: false, json: null, erro: "ANTHROPIC_API_KEY não configurada" };
  if (await iaBloqueadaPeloLimite()) return { ok: false, json: null, erro: ERRO_LIMITE_IA };
  const modelo = corpo.modelo?.trim() || modeloAnthropic(corpo.nivel, process.env);
  try {
    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "x-api-key": String(process.env.ANTHROPIC_API_KEY).trim(),
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: modelo,
        max_tokens: corpo.maxTokens ?? 1500,
        system: corpo.system,
        messages: corpo.messages,
        tools: corpo.tools,
        ...(corpo.toolChoice ? { tool_choice: corpo.toolChoice } : {}),
      }),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, json, erro: json?.error?.message || `Erro ${res.status} na IA` };
    void registrarUsoIa({
      recurso: corpo.recurso, modelo, provedor: "anthropic",
      entrada: Number(json?.usage?.input_tokens ?? 0), saida: Number(json?.usage?.output_tokens ?? 0),
    });
    return { ok: true, json };
  } catch (e) {
    return { ok: false, json: null, erro: e instanceof Error ? e.message : String(e) };
  }
}
