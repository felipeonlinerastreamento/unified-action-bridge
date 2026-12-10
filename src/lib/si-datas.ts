// Regras puras da data de serviço vinda do Seu Instalador (rotina si-datas-servico).

const un = (x: any) => (x && typeof x === "object" && "data" in x && !Array.isArray(x.data) && x.data ? x.data : x);

/** OS ligada a uma solicitação (GET /requests/{id}); null enquanto não aprovada. */
export function osDaSolicitacao(resposta: any): string | null {
  const r = un(resposta);
  const req = r?.request ?? r;
  return req?.orderId ? String(req.orderId) : null;
}

/** Data agendada e técnico da OS (GET /orders/{id}). */
export function dataDaOS(resposta: any): { scheduledAt: string | null; tecnico: string | null } {
  const r = un(resposta);
  const o = r?.order ?? r;
  const t = o?.technician ?? o?.thirdPartyTechnician ?? null;
  return {
    scheduledAt: o?.scheduledAt ? String(o.scheduledAt) : null,
    tecnico: t ? String(t.name ?? t.nome ?? "") || null : null,
  };
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  const tz = { timeZone: "America/Sao_Paulo" } as const;
  return `${d.toLocaleDateString("pt-BR", tz)} ${d.toLocaleTimeString("pt-BR", { ...tz, hour: "2-digit", minute: "2-digit" })}`;
};

/** Mudou a data? Devolve o comentário para o chamado (ou null se nada mudou). */
export function comentarioDataServico(anterior: string | null, nova: string, tecnico: string | null): string | null {
  if (anterior && new Date(anterior).getTime() === new Date(nova).getTime()) return null;
  const base = anterior ? `Seu Instalador alterou a data do serviço: ${fmt(anterior)} → ${fmt(nova)}` : `Seu Instalador definiu a data do serviço: ${fmt(nova)}`;
  return `${base}${tecnico ? ` · técnico ${tecnico}` : ""}. Data de liberação no Laboratório ajustada para o mesmo dia.`;
}

/** Dia de São Paulo (AAAA-MM-DD) de um horário. */
export const diaSP = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
