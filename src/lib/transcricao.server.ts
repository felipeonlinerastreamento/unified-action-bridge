// Transcrição de áudio do WhatsApp (o cliente manda áudio; o robô e o operador leem o texto).
// Usa um serviço compatível com a API de transcrição da OpenAI (OpenAI ou Groq):
//   TRANSCRICAO_API_KEY  (obrigatória)
//   TRANSCRICAO_URL      (padrão: OpenAI; Groq: https://api.groq.com/openai/v1/audio/transcriptions)
//   TRANSCRICAO_MODELO   (padrão: gpt-4o-mini-transcribe; Groq: whisper-large-v3-turbo)

const env = (n: string) => (process.env[n] || "").trim();

/** Chave da Groq começa com "gsk_": usa o endereço e o modelo da Groq sem precisar configurar mais nada. */
function ehGroq(): boolean {
  return env("TRANSCRICAO_API_KEY").startsWith("gsk_");
}

export function transcricaoConfigurada(): boolean {
  return !!env("TRANSCRICAO_API_KEY");
}

/** Baixa o áudio e devolve o texto (ou null). Limite de 15 MB e 25 s. */
export async function transcreverAudio(url: string): Promise<string | null> {
  if (!transcricaoConfigurada() || !url) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25_000);
  try {
    const audio = await fetch(url, { signal: ctrl.signal });
    if (!audio.ok) return null;
    const buf = await audio.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > 15 * 1024 * 1024) return null;
    const tipo = audio.headers.get("content-type") || "audio/ogg";
    const ext = tipo.includes("mpeg") ? "mp3" : tipo.includes("mp4") || tipo.includes("m4a") ? "m4a" : tipo.includes("wav") ? "wav" : "ogg";
    const form = new FormData();
    form.append("file", new Blob([buf], { type: tipo }), `audio.${ext}`);
    form.append("model", env("TRANSCRICAO_MODELO") || (ehGroq() ? "whisper-large-v3-turbo" : "gpt-4o-mini-transcribe"));
    form.append("language", "pt");
    const url = env("TRANSCRICAO_URL") || (ehGroq() ? "https://api.groq.com/openai/v1/audio/transcriptions" : "https://api.openai.com/v1/audio/transcriptions");
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("TRANSCRICAO_API_KEY")}` },
      body: form,
      signal: ctrl.signal,
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) { console.warn("[transcricao] erro", res.status, j?.error?.message ?? ""); return null; }
    const texto = String(j?.text ?? "").trim();
    return texto || null;
  } catch (e: any) {
    console.warn("[transcricao] falhou:", e?.message ?? e);
    return null;
  } finally {
    clearTimeout(t);
  }
}
