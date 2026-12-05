// Auditoria de qualidade do atendimento no chat (WhatsApp) com IA.
// Regras puras: critérios, transcrição da conversa, pedido para a IA, leitura da resposta e amostragem.

export type Criterio = { id: string; nome: string; descricao: string; peso: number };

export const CRITERIOS_PADRAO: Criterio[] = [
  { id: "cordialidade", nome: "Cordialidade", descricao: "Cumprimenta, usa tom educado e se despede; trata o cliente pelo nome quando possível.", peso: 1 },
  { id: "clareza", nome: "Clareza", descricao: "Respostas fáceis de entender; o cliente não precisou perguntar de novo a mesma coisa.", peso: 1 },
  { id: "resolucao", nome: "Resolução", descricao: "Resolveu o pedido ou deixou claro o próximo passo e o prazo; não só empurrou o problema.", peso: 2 },
  { id: "procedimento", nome: "Procedimento", descricao: "Confirmou os dados necessários (nome, placa ou CPF quando aplicável) e seguiu o roteiro da empresa.", peso: 1 },
  { id: "portugues", nome: "Português e profissionalismo", descricao: "Escrita correta, sem gírias ou abreviações excessivas, mensagens completas.", peso: 1 },
  { id: "empatia", nome: "Empatia", descricao: "Reconhece a situação do cliente; com cliente irritado, acalma em vez de piorar.", peso: 1 },
];

export type MensagemConversa = { from_me: boolean; text: string | null; created_at: string; media_type?: string | null; is_whisper?: boolean | null; is_bot_message?: boolean | null };

/** Texto da conversa para a IA: sem notas internas, com hora e quem falou; corta conversas muito longas. */
export function montarTranscricao(msgs: MensagemConversa[], maxCaracteres = 12_000): string {
  const linhas = msgs
    .filter((m) => !m.is_whisper)
    .map((m) => {
      const quem = m.from_me ? (m.is_bot_message ? "Robô" : "Operador") : "Cliente";
      const hora = new Date(m.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
      const texto = (m.text ?? "").trim() || (m.media_type ? `[${m.media_type}]` : "");
      return texto ? `[${hora}] ${quem}: ${texto.replace(/\s+/g, " ")}` : "";
    })
    .filter(Boolean);
  let total = 0;
  const fim: string[] = [];
  // Guarda o fim da conversa (onde está o desfecho) se precisar cortar.
  for (let i = linhas.length - 1; i >= 0; i--) {
    total += linhas[i].length + 1;
    if (total > maxCaracteres) { fim.unshift("[… início da conversa omitido …]"); break; }
    fim.unshift(linhas[i]);
  }
  return fim.join("\n");
}

/** Há conversa de verdade para avaliar (cliente e operador humano falaram)? */
export function temConteudoParaAuditar(msgs: MensagemConversa[]): boolean {
  const humanos = msgs.filter((m) => !m.is_whisper && (m.text ?? "").trim());
  return humanos.some((m) => m.from_me && !m.is_bot_message) && humanos.some((m) => !m.from_me);
}

export function promptAuditoria(criterios: Criterio[], instrucoesExtras?: string | null): string {
  const lista = criterios.map((c) => `- "${c.id}" (${c.nome}): ${c.descricao}`).join("\n");
  return `Você é um auditor de qualidade de atendimento de uma empresa de rastreamento veicular (Brasil).
Avalie SOMENTE as mensagens do "Operador" (mensagens do "Robô" são automáticas e não contam), numa conversa de WhatsApp com o cliente.
Dê nota de 0 a 10 para cada critério abaixo. Seja justo: 10 = exemplar, 7 = bom com pequenos ajustes, 5 = regular, abaixo de 4 = problema sério.
Se um critério não se aplica à conversa (ex.: não havia dado a confirmar), dê null nele.

Critérios:
${lista}
${instrucoesExtras?.trim() ? `\nRegras da empresa a considerar:\n${instrucoesExtras.trim()}\n` : ""}
Responda SOMENTE com um JSON neste formato:
{"notas": {"<id do critério>": <0-10 ou null>, ...},
 "resumo": "uma frase com o principal ponto a melhorar ou, se foi muito bom, o que foi exemplar",
 "pontos": [{"trecho": "trecho curto e literal da mensagem do operador (até 120 caracteres)", "comentario": "o que melhorar ou por que foi bom", "positivo": true|false}]}
No máximo 3 pontos. Não invente trechos: copie da conversa.`;
}

export type ResultadoAuditoria = {
  notas: Record<string, number | null>;
  nota: number | null;
  resumo: string;
  pontos: { trecho: string; comentario: string; positivo: boolean }[];
};

/** Nota geral 0–10: média ponderada dos critérios com nota (1 casa). */
export function notaPonderada(notas: Record<string, number | null>, criterios: Criterio[]): number | null {
  let soma = 0, pesos = 0;
  for (const c of criterios) {
    const n = notas[c.id];
    if (typeof n === "number" && Number.isFinite(n)) { soma += n * c.peso; pesos += c.peso; }
  }
  return pesos ? Math.round((soma / pesos) * 10) / 10 : null;
}

/** Lê e valida a resposta da IA (aceita texto em volta do JSON). */
export function lerResultadoAuditoria(texto: string, criterios: Criterio[]): ResultadoAuditoria | null {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return null; }
  const notas: Record<string, number | null> = {};
  for (const c of criterios) {
    const v = j?.notas?.[c.id];
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : null;
    notas[c.id] = n != null && Number.isFinite(n) ? Math.min(10, Math.max(0, Math.round(n * 10) / 10)) : null;
  }
  const pontos = (Array.isArray(j?.pontos) ? j.pontos : [])
    .slice(0, 3)
    .map((p: any) => ({ trecho: String(p?.trecho ?? "").slice(0, 200), comentario: String(p?.comentario ?? "").slice(0, 300), positivo: p?.positivo === true }))
    .filter((p: any) => p.comentario);
  return { notas, nota: notaPonderada(notas, criterios), resumo: String(j?.resumo ?? "").slice(0, 400), pontos };
}

/** Amostragem estável: a mesma conversa sempre cai (ou não) na amostra para o mesmo percentual. */
export function entraNaAmostra(id: string, percentual: number): boolean {
  if (percentual >= 100) return true;
  if (percentual <= 0) return false;
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100) < percentual;
}
