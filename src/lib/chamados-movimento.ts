/**
 * Regras do conector do Claude para "última atualização" dos atendimentos (visão service_tickets_movimento, 0143).
 * Funções puras, testáveis sem banco.
 */

/** Status que ainda contam como chamado em aberto (tudo menos finalizado). */
export const STATUS_EM_ABERTO = ["aberto", "em_andamento", "reaberto"] as const;

export type OrdemChamados = "mais_recentes" | "mais_parados" | "atualizados_recentemente";

/** Coluna e direção da ordenação pedida. */
export function ordemDe(ordem: OrdemChamados | undefined): { coluna: string; ascendente: boolean } {
  if (ordem === "mais_parados") return { coluna: "ultima_atualizacao", ascendente: true };
  if (ordem === "atualizados_recentemente") return { coluna: "ultima_atualizacao", ascendente: false };
  return { coluna: "created_at", ascendente: false };
}

/** Limite ISO para "sem atualização há N dias": a última atualização tem de ser anterior a este instante. */
export function limiteSemAtualizacao(dias: number, agora: Date = new Date()): string {
  return new Date(agora.getTime() - dias * 86_400_000).toISOString();
}

/** Dias inteiros desde a data (0 se for hoje ou no futuro; null se não houver data). */
export function diasDesde(iso: string | null | undefined, agora: Date = new Date()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((agora.getTime() - t) / 86_400_000));
}

type LinhaMovimento = {
  ultima_atualizacao?: string | null;
  conversa_ultima_mensagem_em?: string | null;
  conversa_ultima_mensagem_nossa?: boolean | null;
  [k: string]: unknown;
};

/**
 * Acrescenta dias_sem_atualizacao e, quando o cliente mandou mensagem na conversa depois da última
 * atualização do chamado, cliente_respondeu_depois = true (sinal de que alguém precisa olhar).
 */
export function comDias<T extends LinhaMovimento>(linha: T, agora: Date = new Date()) {
  const ultima = linha.ultima_atualizacao ?? null;
  const conversa = linha.conversa_ultima_mensagem_em ?? null;
  const clienteRespondeuDepois =
    !!conversa && !!ultima && linha.conversa_ultima_mensagem_nossa === false &&
    new Date(conversa).getTime() > new Date(ultima).getTime();
  return {
    ...linha,
    dias_sem_atualizacao: diasDesde(ultima, agora),
    cliente_respondeu_depois: clienteRespondeuDepois,
  };
}
