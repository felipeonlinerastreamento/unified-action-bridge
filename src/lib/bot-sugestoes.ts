/**
 * Regras da aba Sugestões do Robô de Atendimento (tela de configuração).
 * Puras, para ficarem testáveis sem banco.
 */

export type ModoRobo = "desligado" | "observando" | "respondendo";

/** Modo único da tela a partir das duas chaves gravadas no banco (observação tem precedência, como no motor). */
export function modoDoRobo(s: { is_enabled?: boolean | null; observe_only?: boolean | null } | null | undefined): ModoRobo {
  if (s?.observe_only) return "observando";
  if (s?.is_enabled) return "respondendo";
  return "desligado";
}

/** Chaves a gravar para cada modo escolhido na tela. */
export function chavesDoModo(modo: ModoRobo): { is_enabled: boolean; observe_only: boolean } {
  if (modo === "respondendo") return { is_enabled: true, observe_only: false };
  if (modo === "observando") return { is_enabled: false, observe_only: true };
  return { is_enabled: false, observe_only: false };
}

const normalizar = (s: string) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s?]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const CURTAS = new Set([
  "ok", "okay", "sim", "nao", "certo", "blz", "beleza", "ta", "ta bom", "joia", "fechado", "entendido",
  "perfeito", "show", "vlw", "valeu", "otimo", "obrigado", "obrigada", "obg", "brigado", "brigada",
  "muito obrigado", "muito obrigada", "ok obrigado", "ok obrigada", "por nada", "de nada", "feito",
  "pronto", "correto", "confirmado", "confirmei", "aceito", "combinado", "isso", "isso mesmo",
  "somente", "so isso", "seria somente isso", "e so", "ligado", "passei", "tudo bem", "bom dia",
  "boa tarde", "boa noite", "ola", "oi",
]);

/**
 * Mensagem que não vale virar automação: agradecimento, confirmação curta, marcador de mídia,
 * texto assinado por operador ("*Nome*: ...") ou só pontuação/números (placa solta, ano).
 */
export function ehRuido(texto: string): boolean {
  const bruto = String(texto || "").trim();
  if (!bruto) return true;
  if (/^\*[^*]+\*\s*:/.test(bruto)) return true; // mensagem assinada por atendente
  if (/^\[[^\]]+\]/.test(bruto)) return true; // [contato], [imagem]...
  const n = normalizar(bruto).replace(/\?/g, "").trim();
  if (!n) return true;
  if (CURTAS.has(n)) return true;
  const palavras = n.split(" ");
  if (palavras.every((p) => CURTAS.has(p))) return true;
  if (palavras.length <= 2 && palavras.every((p) => /\d/.test(p) || p.length <= 3)) return true; // placa, ano, código
  return false;
}

/** Separa as perguntas úteis do ruído, mantendo a ordem recebida. */
export function separarRuido<T extends { text: string }>(itens: T[]): { uteis: T[]; ruido: T[] } {
  const uteis: T[] = [];
  const ruido: T[] = [];
  for (const i of itens) (ehRuido(i.text) ? ruido : uteis).push(i);
  return { uteis, ruido };
}

/** Quantas mensagens um assunto recebeu, pelo nome (painel de 30 dias). */
export function contagemDoAssunto(nome: string, topIntents: Array<{ name: string; count: number }> | undefined): number {
  return topIntents?.find((t) => t.name === nome)?.count ?? 0;
}
