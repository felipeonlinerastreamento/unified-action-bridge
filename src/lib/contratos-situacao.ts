/**
 * Alterar a situação de um contrato à mão (Contratos › "Alterar situação"), por gestor/admin.
 * Marcar como assinado segue o mesmo fluxo da assinatura: grava a data, o canal "manual",
 * abre a vigência (se o contrato ainda não tem início) e passa a contar nos avisos de vencimento e reajuste.
 */
export type SituacaoManual = "assinado" | "enviado" | "nao_assinado" | "cancelado";

export const SITUACAO_MANUAL_LABEL: Record<SituacaoManual, string> = {
  assinado: "Assinado (assinado fora do sistema)",
  enviado: "Aguardando assinatura",
  nao_assinado: "Sem assinatura",
  cancelado: "Cancelado",
};

type Base = {
  status: string; provedor?: string | null; enviado_em?: string | null; token?: string | null;
  provedor_documento_id?: string | null; tipo_documento?: string | null; vigencia_inicio?: string | null;
  dados?: any;
};

/** Voltar para "Aguardando assinatura" só faz sentido se existe um link de assinatura (próprio ou Autentique). */
export function temLinkDeAssinatura(c: Base): boolean {
  if (!c.enviado_em) return false;
  if (c.provedor === "gsystem") return false;
  if (c.provedor === "autentique") return !!c.provedor_documento_id;
  return c.token === undefined ? true : !!c.token;
}

/** Para quais situações este contrato pode ir. Rascunho precisa ser enviado antes; cancelado não volta. */
export function destinosPermitidos(c: Base): SituacaoManual[] {
  switch (c.status) {
    case "enviado": return ["assinado", "nao_assinado", "cancelado"];
    case "nao_assinado": return [...(temLinkDeAssinatura(c) ? ["enviado" as const] : []), "assinado", "cancelado"];
    case "aceito_tacito": return ["assinado", "cancelado"];
    case "assinado": return [...(temLinkDeAssinatura(c) ? ["enviado" as const] : []), "nao_assinado", "cancelado"];
    default: return [];
  }
}

export function motivoSemDestino(c: Base): string {
  if (c.status === "rascunho") return "Rascunho: envie o contrato (ou gere o documento) antes de mudar a situação.";
  if (c.status === "cancelado") return "Contrato cancelado não muda de situação.";
  return "Nenhuma mudança disponível.";
}

/** Data da assinatura: a escolhida; sem ela, a do anexo no GSystem; sem ela, hoje. Meio-dia de Brasília. */
export function dataDaAssinatura(c: Base, escolhida: string | null | undefined, hoje: string): string {
  const d = (escolhida && /^\d{4}-\d{2}-\d{2}$/.test(escolhida) ? escolhida : null)
    ?? (typeof c.dados?.anexado_em === "string" ? c.dados.anexado_em.slice(0, 10) : null)
    ?? hoje;
  return d;
}

export function isoMeioDiaSP(data: string): string {
  return new Date(`${data}T12:00:00-03:00`).toISOString();
}

/** O que gravar no contrato para ir à situação pedida. */
export function patchSituacao(c: Base, para: SituacaoManual, opts: { data?: string | null; motivo?: string | null; hoje: string }): Record<string, unknown> {
  if (!destinosPermitidos(c).includes(para)) throw new Error(`Não dá para mudar de "${c.status}" para "${para}". ${destinosPermitidos(c).length ? "" : motivoSemDestino(c)}`.trim());
  if (para === "assinado") {
    const data = dataDaAssinatura(c, opts.data, opts.hoje);
    if (data > opts.hoje) throw new Error("A data da assinatura não pode ser no futuro.");
    const p: Record<string, unknown> = { status: "assinado", assinado_em: isoMeioDiaSP(data), assinatura_canal: "manual" };
    if (!c.vigencia_inicio && c.tipo_documento !== "termo") p.vigencia_inicio = data;
    return p;
  }
  if (para === "cancelado") {
    const m = (opts.motivo ?? "").trim();
    if (m.length < 3) throw new Error("Informe o motivo do cancelamento.");
    return { status: "cancelado", cancelado_motivo: m };
  }
  return { status: para, assinado_em: null, assinatura_canal: null, assinatura_nome: null };
}

export const EVENTO_DA_SITUACAO: Record<SituacaoManual, string> = {
  assinado: "marcado_assinado", enviado: "marcado_aguardando", nao_assinado: "marcado_nao_assinado", cancelado: "cancelado",
};
