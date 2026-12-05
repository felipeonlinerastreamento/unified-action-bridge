// Regras puras da sincronização com o Seu Instalador (testadas).
import { timingSafeEqual } from "crypto";

export function chaveConfere(recebida: string | null, esperada: string | undefined): boolean {
  const a = Buffer.from(String(recebida || ""));
  const b = Buffer.from(String(esperada || ""));
  return !!esperada && a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/** Telefones equivalentes ao informado (com/sem 55 e com/sem 9º dígito), só dígitos. */
export function telefonesEquivalentes(telefone: string): string[] {
  let d = String(telefone || "").replace(/\D/g, "");
  if (!d) return [];
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  const out = new Set<string>([d]);
  if (/^55\d{2}9\d{8}$/.test(d)) out.add(d.slice(0, 4) + d.slice(5));
  if (/^55\d{2}[6-9]\d{7}$/.test(d)) out.add(d.slice(0, 4) + "9" + d.slice(4));
  return [...out];
}

