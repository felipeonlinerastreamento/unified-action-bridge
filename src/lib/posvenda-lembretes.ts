// Lembretes do Pós-venda: regras puras (testadas).
export type TipoLembrete = "lembrete" | "vencimento" | "agendamento";

export const TIPOS_LEMBRETE: { key: TipoLembrete; label: string; ajuda: string }[] = [
  { key: "lembrete", label: "Lembrete", ajuda: "Aviso no sino para você e o responsável do cliente." },
  { key: "vencimento", label: "Vencimento de item oferecido", ajuda: "Item cadastrado em CRM › Parâmetros; avisa antes de vencer." },
  { key: "agendamento", label: "Passar para Agendamento", ajuda: "Avisa a equipe do setor Agendamento na data escolhida." },
];

/** Soma dias a uma data AAAA-MM-DD. */
export function somarDias(data: string, dias: number): string {
  const [y, m, d] = data.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + dias));
  return t.toISOString().slice(0, 10);
}

/** Data sugerida do aviso: vencimento → N dias antes (sem passar de hoje); agendamento → hoje; lembrete → amanhã. */
export function dataSugerida(tipo: TipoLembrete, hoje: string, venceEm?: string, diasAntes = 7): string {
  if (tipo === "agendamento") return hoje;
  if (tipo === "vencimento" && venceEm) {
    const d = somarDias(venceEm, -diasAntes);
    return d < hoje ? hoje : d;
  }
  return somarDias(hoje, 1);
}

/** Data e hora de Brasília (UTC−3) para ISO. */
export function lembrarEmISO(data: string, hora: string): string {
  return `${data}T${(hora || "09:00").slice(0, 5)}:00-03:00`;
}

/** CNPJ/CPF só com dígitos → formatos usados no cadastro de empresas. */
export function formatosDocumento(doc: string): string[] {
  const d = String(doc || "").replace(/\D/g, "");
  if (d.length === 14) return [d, `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`];
  if (d.length === 11) return [d, `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`];
  return d ? [d] : [];
}
