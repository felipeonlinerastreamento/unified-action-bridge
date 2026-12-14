/**
 * Lembretes das oportunidades do CRM (tabela crm_oportunidade_lembretes, migração 0147).
 * Regras puras usadas pela tela e pelo conector do Claude.
 */
export type LembreteOport = { lembrar_em: string; notificado_em: string | null; concluido_em: string | null };
export type SituacaoLembrete = "concluido" | "atrasado" | "hoje" | "futuro";
export type PeriodoLembrete = "hoje" | "atrasados" | "proximos_7_dias" | "pendentes" | "todos";

/** Data (AAAA-MM-DD) no fuso de São Paulo. */
export function diaSP(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function situacaoLembrete(l: LembreteOport, agora = new Date()): SituacaoLembrete {
  if (l.concluido_em) return "concluido";
  const quando = new Date(l.lembrar_em);
  if (diaSP(quando) === diaSP(agora)) return quando <= agora ? "atrasado" : "hoje";
  return quando < agora ? "atrasado" : "futuro";
}

export const ROTULO_SITUACAO: Record<SituacaoLembrete, string> = {
  concluido: "Concluído", atrasado: "Vencido", hoje: "Hoje", futuro: "Agendado",
};

/** Filtra os lembretes pelo período pedido (o conector usa para "o que tenho hoje?"). */
export function filtrarPeriodo<T extends LembreteOport>(lista: T[], periodo: PeriodoLembrete, agora = new Date()): T[] {
  const hoje = diaSP(agora);
  const limite7 = new Date(agora.getTime() + 7 * 86_400_000);
  return lista.filter((l) => {
    const s = situacaoLembrete(l, agora);
    switch (periodo) {
      case "todos": return true;
      case "pendentes": return s !== "concluido";
      case "atrasados": return s === "atrasado";
      case "hoje": return s !== "concluido" && diaSP(new Date(l.lembrar_em)) === hoje;
      case "proximos_7_dias": return s !== "concluido" && new Date(l.lembrar_em) <= limite7;
    }
  });
}

/** Valor para <input type="datetime-local"> → ISO com o fuso de São Paulo (-03:00). */
export function localSPParaIso(v: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  return new Date(`${v}:00-03:00`).toISOString();
}

/** Formata para exibir (dd/mm/aaaa hh:mm, horário de São Paulo). */
export function formatarSP(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
