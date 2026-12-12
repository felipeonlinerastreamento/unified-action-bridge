// Robô de Atendimento — escolha do assunto antes de responder (regras puras, sem banco nem IA).
//
// As palavras-chave das automações só indicam candidatos. A resposta pronta sai direto apenas
// quando o assunto está claro (mensagem curta e um só assunto); nos outros casos a IA confirma,
// olhando só os candidatos, ou o robô fica no "um momento" em vez de responder fora de contexto.
// As três automações de boleto viram um assunto só, que não pede o que o cadastro já informa.

/** O mínimo de uma automação que estas regras olham. */
type BotRule = { id: string; name: string; keywords: string[]; target_sector: string | null };

function normalizeText(s: string): string {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** Até quantas palavras a mensagem conta como "direta" (ex.: "segunda via do boleto"). */
export const PALAVRAS_ASSUNTO_CLARO = 5;

export function contarPalavras(texto: string): number {
  return normalizeText(texto).split(/[^a-z0-9]+/).filter(Boolean).length;
}

const BOLETO_RE = /\b(boleto|boleta|fatura|2a via|2 via|segunda via|nota fiscal|nf|financeiro|pagamento)\b/;

/** Automação do assunto boleto/financeiro (2ª via, nota fiscal do boleto, financeiro). */
export function ehAssuntoBoleto(rule: Pick<BotRule, "name" | "keywords" | "target_sector">): boolean {
  if (normalizeText(String(rule.target_sector ?? "")) === "financeiro") return true;
  return BOLETO_RE.test(normalizeText(String(rule.name ?? "")).replace(/ª/g, "a"));
}

/** Várias automações de boleto que casaram contam como um assunto só (fica a primeira). */
export function unificarBoleto<T extends Pick<BotRule, "name" | "keywords" | "target_sector">>(regras: T[]): T[] {
  let viuBoleto = false;
  return regras.filter((r) => {
    if (!ehAssuntoBoleto(r)) return true;
    if (viuBoleto) return false;
    viuBoleto = true;
    return true;
  });
}

/**
 * A palavra-chave basta? Só com um assunto (fora a saudação) e mensagem curta. Frases longas,
 * como "pede eles para não atrasar...", precisam de alguém (a IA) entender o assunto.
 */
export function assuntoClaro(texto: string, especificas: Pick<BotRule, "id">[]): boolean {
  return especificas.length === 1 && contarPalavras(texto) <= PALAVRAS_ASSUNTO_CLARO;
}

export const BOLETO_CLIENTE_CADASTRADO = "Claro, já vou verificar o boleto para você.";
export const BOLETO_SEM_CADASTRO = "Claro! Me informe por favor o CNPJ ou CPF do cadastro para eu localizar o boleto.";

/** Texto único do assunto boleto: com cadastro não pede nada; sem cadastro pede só CNPJ ou CPF. */
export function respostaBoleto(clienteCadastrado: boolean, documentoNaMensagem: boolean): string {
  return clienteCadastrado || documentoNaMensagem ? BOLETO_CLIENTE_CADASTRADO : BOLETO_SEM_CADASTRO;
}
