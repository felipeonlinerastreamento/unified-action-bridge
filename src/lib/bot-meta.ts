// Evolução da meta de automação do robô de atendimento (aba "Evolução da meta").
import { semanaDe } from "./operator-scorecard";

export const META_PADRAO = 70;
export const REGRA_RESPOSTA_PADRAO = "Dúvida (resposta padrão)";

export type LogRobo = { created_at: string; outcome: string; rule_name: string | null; detected_intent?: string | null };

/** Modo conversa: o robô chamou (ou, na escuta, chamaria) uma pessoa. */
export function chamouOperador(l: LogRobo): boolean {
  return l.outcome === "handoff" || (l.outcome === "simulated" && String(l.detected_intent ?? "").startsWith("Chamaria"));
}

/** Mensagem que o robô respondeu (ou responderia, em observação) com um assunto de verdade. */
export function resolvidaPeloRobo(l: LogRobo): boolean {
  return (l.outcome === "sent" || l.outcome === "simulated") && !!l.rule_name && l.rule_name !== REGRA_RESPOSTA_PADRAO && !chamouOperador(l);
}

/** Entra na conta: o robô avaliou a mensagem (sem as puladas porque já havia humano no atendimento). */
export function contaNaMeta(l: LogRobo): boolean {
  return l.outcome === "sent" || l.outcome === "simulated" || l.outcome === "unmatched" || l.outcome === "handoff";
}

export type SemanaMeta = { semana: string; avaliadas: number; resolvidas: number; padrao: number; semAssunto: number; chamouOperador: number; pct: number };

export function evolucaoSemanal(logs: LogRobo[]): SemanaMeta[] {
  const m = new Map<string, SemanaMeta>();
  for (const l of logs) {
    if (!contaNaMeta(l)) continue;
    const s = semanaDe(l.created_at);
    const r = m.get(s) ?? { semana: s, avaliadas: 0, resolvidas: 0, padrao: 0, semAssunto: 0, chamouOperador: 0, pct: 0 };
    r.avaliadas++;
    if (resolvidaPeloRobo(l)) r.resolvidas++;
    else if (chamouOperador(l)) r.chamouOperador++;
    else if (l.outcome === "unmatched") r.semAssunto++;
    else r.padrao++;
    m.set(s, r);
  }
  return [...m.values()]
    .map((r) => ({ ...r, pct: r.avaliadas ? Math.round((r.resolvidas / r.avaliadas) * 1000) / 10 : 0 }))
    .sort((a, b) => a.semana.localeCompare(b.semana));
}

/** Por assunto: quanto cada regra cobre do volume avaliado. */
export function coberturaPorAssunto(logs: LogRobo[]): { assunto: string; qtd: number; pct: number }[] {
  const validos = logs.filter(contaNaMeta);
  const m = new Map<string, number>();
  for (const l of validos) {
    const k = resolvidaPeloRobo(l) ? l.rule_name!
      : chamouOperador(l) ? "Chamou o operador"
      : l.outcome === "unmatched" ? "Não entendeu" : REGRA_RESPOSTA_PADRAO;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([assunto, qtd]) => ({ assunto, qtd, pct: validos.length ? Math.round((qtd / validos.length) * 1000) / 10 : 0 }))
    .sort((a, b) => b.qtd - a.qtd);
}

export type Avaliacao = { voto: number; validacao: string | null };

/** Aprovação das respostas pelos operadores (validação da gestão prevalece: descartada não conta). */
export function resumoAvaliacoes(av: Avaliacao[]): { positivas: number; negativas: number; pendentes: number; pctPositiva: number | null } {
  const validas = av.filter((a) => a.validacao !== "descartada");
  const positivas = validas.filter((a) => a.voto > 0).length;
  const negativas = validas.filter((a) => a.voto < 0).length;
  const pendentes = av.filter((a) => !a.validacao).length;
  const total = positivas + negativas;
  return { positivas, negativas, pendentes, pctPositiva: total ? Math.round((positivas / total) * 100) : null };
}
