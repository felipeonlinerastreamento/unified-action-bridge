/**
 * Oportunidade lançada pelo atendente ao finalizar um chat da categoria "Assuntos comerciais".
 * A oportunidade fica com quem atendeu (owner = atendente). Regras puras, testadas em
 * oportunidade-finalizacao.test.ts.
 */

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** A categoria (tipo de pendência) é "Assuntos comerciais"? Aceita singular/plural, acento e caixa. */
export function ehAssuntoComercial(categoria: string | null | undefined): boolean {
  return /\bassuntos?\s+comerciai?s?\b|\bassuntos?\s+comercial\b/.test(semAcento(String(categoria ?? "")));
}

export type FormOportunidadeFinalizacao = {
  titulo: string;
  valorMensal: string;
  categoriaId: string;
  observacao: string;
};

export const FORM_OPORTUNIDADE_VAZIO: FormOportunidadeFinalizacao = { titulo: "", valorMensal: "", categoriaId: "", observacao: "" };

/** "R$ 1.250,50" / "1250.5" / "450" → número; vazio ou inválido → null. */
export function lerValor(v: string | number | null | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  const s = String(v ?? "").replace(/[^\d.,]/g, "");
  if (!s) return null;
  const normal = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/\.(?=\d{3}(\D|$))/g, "");
  const n = Number(normal);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** Erro a mostrar ao atendente, ou null se pode lançar. */
export function validarOportunidade(f: FormOportunidadeFinalizacao): string | null {
  if (!f.titulo.trim()) return "Informe o que o cliente quer (título da oportunidade).";
  if (f.valorMensal.trim() && lerValor(f.valorMensal) === null) return "Valor mensal inválido.";
  return null;
}

/** Título que aparece no Kanban: "<o que o cliente quer> — <cliente>". */
export function tituloOportunidade(titulo: string, cliente: string | null | undefined): string {
  const t = titulo.trim();
  const c = String(cliente ?? "").trim();
  return (c && !t.toLowerCase().includes(c.toLowerCase()) ? `${t} — ${c}` : t).slice(0, 140);
}

export function notasOportunidadeFinalizacao(p: { observacao?: string; protocolo?: string | null; atendente?: string | null }): string {
  const linhas = [
    `Lançada na finalização do atendimento${p.protocolo ? ` (protocolo ${p.protocolo})` : ""}${p.atendente ? ` por ${p.atendente}` : ""} — categoria Assuntos comerciais.`,
  ];
  if (p.observacao?.trim()) linhas.push("", p.observacao.trim());
  return linhas.join("\n");
}
