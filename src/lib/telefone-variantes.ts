// Formas de um mesmo telefone brasileiro como podem estar gravadas em company_phones
// (com/sem 55, com/sem o 9º dígito). Mesma regra da busca da empresa na Central.

export function variantesTelefone(...telefones: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of telefones) {
    const c = String(t ?? "").replace(/\D/g, "");
    if (!c) continue;
    const local = c.length > 11 ? c.slice(-11) : c;
    out.add(c);
    out.add(local);
    if (local.length === 11) out.add(local.slice(0, 2) + local.slice(3));
    if (local.length === 10) out.add(local.slice(0, 2) + "9" + local.slice(2));
  }
  for (const v of [...out]) if (v.length === 10 || v.length === 11) out.add(`55${v}`);
  return [...out].filter((v) => v.length >= 8);
}
