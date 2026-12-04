// Marcações (@) do WhatsApp: em grupos chegam como código interno (LID, 14+ dígitos) ou telefone.
// Troca pelo nome do contato quando conhecido.

const MENCAO = /@(\d{10,})\b/g;

/** Códigos/telefones marcados no texto (só dígitos, sem repetir). */
export function mencoesDoTexto(texto: string | null | undefined): string[] {
  const s = new Set<string>();
  for (const m of String(texto ?? "").matchAll(MENCAO)) s.add(m[1]);
  return [...s];
}

/** Nome para mostrar: nome do contato; sem nome, o telefone formatado. */
export function rotuloDoContato(nome: string | null | undefined, telefone: string | null | undefined): string | null {
  const n = String(nome ?? "").trim();
  if (n) return n;
  const d = String(telefone ?? "").replace(/\D/g, "");
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  if (m) return `(${m[1]}) ${m[2]}-${m[3]}`;
  return d || null;
}

/** Troca "@<código>" por "@Nome" usando o mapa (código ou telefone → rótulo). */
export function trocarMencoes(texto: string, nomes: Map<string, string>): string {
  if (!texto || !nomes.size) return texto;
  return texto.replace(MENCAO, (tudo, d: string) => {
    const r = nomes.get(d) ?? (d.length <= 13 ? nomes.get(d.startsWith("55") ? d.slice(2) : `55${d}`) : undefined);
    return r ? `@${r}` : tudo;
  });
}
