// Quem é o "responsável" de um chamado, igual em todas as telas de Atendimentos:
// o operador atribuído; sem atribuição, quem abriu; sem isso, o primeiro agente vinculado.
export type ChamadoResp = {
  assigned_to?: string | null;
  opened_by?: string | null;
  closed_by?: string | null;
  agent_user_ids?: string[] | null;
};

export function responsavelDoChamado(t: ChamadoResp): string | null {
  return t.assigned_to || t.opened_by || (Array.isArray(t.agent_user_ids) ? t.agent_user_ids[0] ?? null : null);
}

/** Filtro "Responsável": quem aparece como responsável, agentes vinculados ou quem finalizou. */
export function chamadoDoOperador(t: ChamadoResp, userId: string): boolean {
  const agentes = Array.isArray(t.agent_user_ids) ? t.agent_user_ids : [];
  return responsavelDoChamado(t) === userId || t.assigned_to === userId || agentes.includes(userId) || t.closed_by === userId;
}
