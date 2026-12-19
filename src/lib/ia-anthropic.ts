/**
 * Regras puras da camada de IA própria (sem rede): converte o formato "chat completions"
 * que o sistema já usa (mensagens system/user/assistant, imagens em data URI) para a
 * Messages API da Anthropic e lê a resposta de volta. Testado em ia-anthropic.test.ts.
 *
 * O envio fica em ia.server.ts; a edge function ai-assistant (Deno) mantém uma cópia
 * própria da conversão de streaming porque não importa de src/.
 */

export type IaNivel = "rapido" | "forte";

export type IaParte =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type IaMensagem = {
  role: "system" | "user" | "assistant";
  content: string | IaParte[];
};

export type IaPedido = {
  /** rapido = classificação/leitura; forte = análises longas. */
  nivel: IaNivel;
  mensagens: IaMensagem[];
  /** Pede um objeto JSON puro na resposta. */
  json?: boolean;
  /** 0–1. Ignorado nos modelos Claude atuais (só aceitam o padrão). */
  temperatura?: number;
  maxTokens?: number;
  /** Modelo usado no gateway do Lovable enquanto ele for o provedor. */
  modeloLovable?: string;
  /** Quem chamou (feature em ai_usage_logs), para o relatório de custos. */
  recurso?: string;
};

export type IaResposta = {
  ok: boolean;
  status: number;
  texto: string;
  modelo: string;
  provedor: "anthropic" | "lovable";
  entrada: number;
  saida: number;
  erro?: string;
};

export const MODELO_PADRAO: Record<IaNivel, string> = {
  rapido: "claude-haiku-5-5",
  forte: "claude-sonnet-5-5",
};

export const INSTRUCAO_JSON =
  "Responda somente com um único objeto JSON válido, sem texto antes ou depois e sem cercas de código.";

/** Escolhe o provedor: Anthropic quando há chave própria; senão o gateway do Lovable (enquanto existir). */
export function escolherProvedor(env: Record<string, string | undefined>): "anthropic" | "lovable" | null {
  if ((env.ANTHROPIC_API_KEY || "").trim()) return "anthropic";
  if ((env.LOVABLE_API_KEY || "").trim()) return "lovable";
  return null;
}

export function modeloAnthropic(nivel: IaNivel, env: Record<string, string | undefined>): string {
  const doEnv = nivel === "forte" ? env.IA_MODELO_FORTE : env.IA_MODELO_RAPIDO;
  return (doEnv || "").trim() || MODELO_PADRAO[nivel];
}

function textoDe(content: IaMensagem["content"]): string {
  if (typeof content === "string") return content;
  return content.map((p) => (p.type === "text" ? p.text : "")).filter(Boolean).join("\n");
}

/** data:<mime>;base64,<dados> → { mime, dados } (null se não for data URI base64). */
export function lerDataUri(url: string): { mime: string; dados: string } | null {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(url);
  return m ? { mime: m[1].toLowerCase(), dados: m[2] } : null;
}

const IMAGENS_ACEITAS = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

function parteAnthropic(p: IaParte): any {
  if (p.type === "text") return { type: "text", text: p.text };
  const d = lerDataUri(p.image_url.url);
  if (!d) return { type: "image", source: { type: "url", url: p.image_url.url } };
  if (d.mime === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data: d.dados } };
  }
  const mime = d.mime === "image/jpg" ? "image/jpeg" : d.mime;
  if (!IMAGENS_ACEITAS.has(mime)) {
    return { type: "text", text: `[arquivo ${d.mime} não suportado para leitura]` };
  }
  return { type: "image", source: { type: "base64", media_type: mime, data: d.dados } };
}

/** Monta o corpo da Messages API. Mensagens system viram o campo system; roles seguidas iguais são unidas. */
export function corpoAnthropic(pedido: IaPedido, modelo: string, stream = false): Record<string, unknown> {
  const sistemas: string[] = [];
  const msgs: { role: "user" | "assistant"; content: any[] }[] = [];
  for (const m of pedido.mensagens) {
    if (m.role === "system") {
      const t = textoDe(m.content).trim();
      if (t) sistemas.push(t);
      continue;
    }
    const partes = (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content.map(parteAnthropic))
      .filter((p: any) => p.type !== "text" || String(p.text ?? "").trim() !== "");
    if (partes.length === 0) continue;
    const ultima = msgs[msgs.length - 1];
    if (ultima && ultima.role === m.role) ultima.content.push(...partes);
    else msgs.push({ role: m.role, content: partes });
  }
  if (msgs.length === 0 || msgs[0].role !== "user") {
    msgs.unshift({ role: "user", content: [{ type: "text", text: "Siga as instruções." }] });
  }
  if (pedido.json) sistemas.push(INSTRUCAO_JSON);
  const corpo: Record<string, unknown> = {
    model: modelo,
    max_tokens: pedido.maxTokens ?? 4096,
    messages: msgs,
  };
  if (sistemas.length) corpo.system = sistemas.join("\n\n");
  if (stream) corpo.stream = true;
  return corpo;
}

/** Junta os blocos de texto da resposta da Messages API. */
export function textoDaRespostaAnthropic(json: any): string {
  const blocos: any[] = Array.isArray(json?.content) ? json.content : [];
  return blocos
    .filter((b) => b?.type === "text")
    .map((b) => String(b.text ?? ""))
    .join("");
}

/** Remove cercas ```json … ``` e texto ao redor, devolvendo o trecho do primeiro { ao último }. */
export function limparJson(texto: string): string {
  const semCerca = texto.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "");
  const ini = semCerca.indexOf("{");
  const fim = semCerca.lastIndexOf("}");
  if (ini >= 0 && fim > ini) return semCerca.slice(ini, fim + 1);
  return semCerca.trim();
}

/** Converte a temperatura para o gateway do Lovable (0–2) a partir da escala 0–1 do sistema. */
export function temperaturaLovable(t: number | undefined): number | undefined {
  if (t == null || !Number.isFinite(t)) return undefined;
  return Math.max(0, Math.min(2, t));
}

/** Mensagem clara para o erro devolvido pela Anthropic (sem expor detalhes internos). */
export function motivoErroIa(status: number, corpo: string): string {
  let msg = "";
  try { msg = String(JSON.parse(corpo)?.error?.message ?? ""); } catch { /* corpo não é JSON */ }
  const m = msg.toLowerCase();
  if (/credit balance|billing|credits/.test(m)) return "Créditos da IA esgotados na conta da Anthropic. Avise o administrador para recarregar.";
  if (status === 401 || /api key|x-api-key|authentication/.test(m)) return "Chave da IA inválida ou expirada (ANTHROPIC_API_KEY). Avise o administrador.";
  if (status === 429 || /rate limit/.test(m)) return "Limite de uso da IA atingido. Tente de novo em alguns instantes.";
  if (status === 529 || /overloaded/.test(m)) return "A IA está sobrecarregada agora. Tente de novo em alguns instantes.";
  if (/model/.test(m) && /not.?found|does not exist|invalid/.test(m)) return "Modelo de IA configurado não existe (IA_MODELO_RAPIDO). Avise o administrador.";
  return `Erro no serviço de IA (${status})${msg ? `: ${msg.slice(0, 160)}` : ""}.`;
}
