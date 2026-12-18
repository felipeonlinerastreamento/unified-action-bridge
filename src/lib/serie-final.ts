// Número do equipamento vindo do Seu Instalador: lá o item pode ter só o final do ID (ex.: 034415),
// aqui o oficial é o completo (ex.: 202602-00127-0034415). Acha o completo pelo final, sem nunca
// escolher sozinho quando o final se repete e sem gravar o número cortado.
import { chaveSerie } from "./disponibilidade";

/** Menor final aceito para casar pelo fim do número. */
export const MIN_FINAL = 5;

const norm = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, "");

/** O número curto é o final do completo (ou os dois são iguais). */
export function ehFinalDaSerie(curto: unknown, completa: unknown): boolean {
  const c = norm(curto);
  const s = norm(completa);
  if (!c || !s) return false;
  if (c === s || chaveSerie(c) === chaveSerie(s)) return true;
  return c.length >= MIN_FINAL && c.length < s.length && s.endsWith(c);
}

/** Parece um número cortado (até 8 caracteres): sem o completo, não grava. */
export function pareceSerieCurta(s: unknown): boolean {
  const n = norm(s);
  return n.length > 0 && n.length <= 8;
}

/** Últimos caracteres para a busca prévia no banco (ilike '%final'). */
export function finalParaBusca(s: unknown): string {
  const n = norm(s);
  return n.slice(-Math.min(MIN_FINAL, n.length));
}

export type SerieResolvida =
  | { tipo: "exato" | "final" | "novo"; serie: string }
  | { tipo: "ambiguo"; series: string[] }
  | { tipo: "nenhum" };

/**
 * Resolve o nome que veio do Seu Instalador para o número completo daqui, entre os números conhecidos
 * (Disponibilidade Física e cadastro do GSystem). Igual primeiro; senão o único que termina com ele.
 * Sem nenhum: número longo entra como está ("novo"); número curto fica de fora ("nenhum").
 */
export function resolverSerie(nomeSi: string, conhecidas: string[]): SerieResolvida {
  const unicas = [...new Map(conhecidas.filter(Boolean).map((s) => [norm(s), s.trim()])).values()];
  const iguais = unicas.filter((s) => norm(s) === norm(nomeSi) || chaveSerie(s) === chaveSerie(nomeSi));
  if (iguais.length === 1) return { tipo: "exato", serie: iguais[0] };
  if (iguais.length > 1) {
    const literal = iguais.find((s) => norm(s) === norm(nomeSi));
    return literal ? { tipo: "exato", serie: literal } : { tipo: "ambiguo", series: iguais.sort() };
  }
  const finais = unicas.filter((s) => ehFinalDaSerie(nomeSi, s));
  if (finais.length === 1) return { tipo: "final", serie: finais[0] };
  if (finais.length > 1) return { tipo: "ambiguo", series: finais.sort() };
  return pareceSerieCurta(nomeSi) ? { tipo: "nenhum" } : { tipo: "novo", serie: String(nomeSi).trim() };
}
