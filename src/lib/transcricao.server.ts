// Transcrição de áudio do WhatsApp (o cliente manda áudio; o robô e o operador leem o texto).
// Usa um serviço compatível com a API de transcrição da OpenAI (OpenAI ou Groq):
//   TRANSCRICAO_API_KEY  (obrigatória)
//   TRANSCRICAO_URL      (padrão: OpenAI; Groq: https://api.groq.com/openai/v1/audio/transcriptions)
//   TRANSCRICAO_MODELO   (padrão: gpt-4o-mini-transcribe; Groq: whisper-large-v3-turbo)

import { iaBloqueadaPeloLimite, registrarUsoIa } from "@/lib/custos-ia.server";
import { ERRO_LIMITE_IA, minutosEstimadosAudio } from "@/lib/custos-sistema";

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
  return (await transcreverAudioDetalhe(url)).texto;
}

/** Igual a transcreverAudio, mas diz o motivo quando não consegue (para o botão "Transcrever"). */
export async function transcreverAudioDetalhe(audioUrl: string): Promise<{ texto: string | null; erro?: string }> {
  if (!transcricaoConfigurada()) return { texto: null, erro: "Transcrição não configurada (falta TRANSCRICAO_API_KEY no servidor)." };
  if (!audioUrl) return { texto: null, erro: "Áudio sem endereço." };
  if (await iaBloqueadaPeloLimite()) return { texto: null, erro: ERRO_LIMITE_IA };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25_000);
  try {
    const audio = await fetch(audioUrl, { signal: ctrl.signal });
    if (!audio.ok) return { texto: null, erro: `Não consegui baixar o áudio (HTTP ${audio.status}).` };
    const buf = await audio.arrayBuffer();
    if (buf.byteLength === 0) return { texto: null, erro: "Áudio vazio." };
    if (buf.byteLength > 15 * 1024 * 1024) return { texto: null, erro: "Áudio maior que 15 MB." };
    const tipo = audio.headers.get("content-type") || "audio/ogg";
    const ext = tipo.includes("mpeg") ? "mp3" : tipo.includes("mp4") || tipo.includes("m4a") ? "m4a" : tipo.includes("wav") ? "wav" : tipo.includes("webm") ? "webm" : "ogg";
    const form = new FormData();
    form.append("file", new Blob([buf], { type: tipo }), `audio.${ext}`);
    const modelo = env("TRANSCRICAO_MODELO") || (ehGroq() ? "whisper-large-v3-turbo" : "gpt-4o-mini-transcribe");
    form.append("model", modelo);
    form.append("language", "pt");
    const servico = env("TRANSCRICAO_URL") || (ehGroq() ? "https://api.groq.com/openai/v1/audio/transcriptions" : "https://api.openai.com/v1/audio/transcriptions");
    const res = await fetch(servico, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("TRANSCRICAO_API_KEY")}` },
      body: form,
      signal: ctrl.signal,
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = String(j?.error?.message ?? "").slice(0, 200);
      console.warn("[transcricao] erro", res.status, msg);
      return { texto: null, erro: `Serviço de transcrição recusou (HTTP ${res.status})${msg ? `: ${msg}` : ""}.` };
    }
    // O serviço cobra por tempo de áudio: grava os minutos (estimados pelo tamanho) para o relatório de custos.
    void registrarUsoIa({
      recurso: "transcricao", modelo, provedor: ehGroq() || servico.includes("groq") ? "groq" : "openai",
      entrada: 0, saida: 0, audioMinutos: minutosEstimadosAudio(buf.byteLength, tipo),
      metadata: { bytes: buf.byteLength },
    });
    const texto = String(j?.text ?? "").trim();
    return texto ? { texto } : { texto: null, erro: "O áudio não tem fala reconhecível." };
  } catch (e: any) {
    console.warn("[transcricao] falhou:", e?.message ?? e);
    return { texto: null, erro: e?.name === "AbortError" ? "Demorou mais de 25 s." : `Falhou: ${e?.message ?? e}` };
  } finally {
    clearTimeout(t);
  }
}
