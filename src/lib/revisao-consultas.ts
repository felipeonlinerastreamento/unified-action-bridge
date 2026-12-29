// Regras puras das consultas ao sistema feitas pelo Claude nas salas (revisao-consultas.server.ts).

/** Modelo do Claude nas salas: Opus por enquanto (Felipe, 28/12/2026). Pendência: seletor por sala, Sonnet nas outras. */
export const MODELO_CLAUDE_SALA_PADRAO = "claude-opus-5-5";
export const MAX_RODADAS_CONSULTA = 6;
export const MAX_RESULTADO_CONSULTA = 30_000;

/** Resultado de consulta muito grande não cabe na conversa: corta com aviso para o modelo pedir algo mais filtrado. */
export function cortarResultado(texto: string, max = MAX_RESULTADO_CONSULTA): string {
  const t = String(texto ?? "");
  return t.length <= max ? t : `${t.slice(0, max)}\n… (resultado cortado: refaça a consulta com filtro menor ou período mais curto)`;
}

/** Texto final da resposta do Claude (blocos de texto, sem os pedidos de consulta). */
export function textoFinalClaude(blocos: any[]): string {
  return (blocos ?? []).filter((b) => b?.type === "text").map((b) => String(b.text ?? "")).join("\n").trim();
}

type Oportunidade = {
  id: string; title: string | null; company_name: string | null; contact_name?: string | null; stage_id: string | null;
  expected_value: number | null; status: string | null; owner_id: string | null; created_by: string | null;
  created_at: string; expected_close_date: string | null; closed_at: string | null; source?: string | null;
};
type Etapa = { id: string; name: string; position: number | null; is_won: boolean | null; is_lost: boolean | null };

/** Situação da oportunidade: pela etapa (ganha/perdida), senão aberta. */
export function situacaoOportunidade(o: Pick<Oportunidade, "stage_id" | "status">, etapas: Etapa[]): "aberta" | "ganha" | "perdida" {
  const e = etapas.find((x) => x.id === o.stage_id);
  if (e?.is_won || o.status === "won" || o.status === "ganha") return "ganha";
  if (e?.is_lost || o.status === "lost" || o.status === "perdida") return "perdida";
  return "aberta";
}

/** Totais por etapa e situação + lista curta, para o Claude responder sobre o funil. */
export function oportunidadesResumo(
  ops: Oportunidade[], etapas: Etapa[], pessoas: { user_id: string; name: string | null }[],
  f: { status: "aberta" | "ganha" | "perdida" | "todas"; limite: number },
) {
  const nome = new Map(pessoas.map((p) => [p.user_id, p.name ?? ""]));
  const etapa = new Map(etapas.map((e) => [e.id, e]));
  const filtradas = ops.filter((o) => f.status === "todas" || situacaoOportunidade(o, etapas) === f.status);
  const valor = (o: Oportunidade) => Number(o.expected_value ?? 0) || 0;
  const porEtapa = new Map<string, { etapa: string; ordem: number; quantidade: number; valor_esperado: number }>();
  const porSituacao: Record<string, { quantidade: number; valor_esperado: number }> = {};
  for (const o of filtradas) {
    const e = o.stage_id ? etapa.get(o.stage_id) : undefined;
    const k = e?.name ?? "Sem etapa";
    const linha = porEtapa.get(k) ?? { etapa: k, ordem: e?.position ?? 999, quantidade: 0, valor_esperado: 0 };
    linha.quantidade++; linha.valor_esperado += valor(o);
    porEtapa.set(k, linha);
    const s = situacaoOportunidade(o, etapas);
    porSituacao[s] = porSituacao[s] ?? { quantidade: 0, valor_esperado: 0 };
    porSituacao[s].quantidade++; porSituacao[s].valor_esperado += valor(o);
  }
  const arred = (n: number) => Math.round(n * 100) / 100;
  return {
    filtro: f.status,
    total: filtradas.length,
    valor_esperado_total: arred(filtradas.reduce((t, o) => t + valor(o), 0)),
    por_situacao: Object.fromEntries(Object.entries(porSituacao).map(([k, v]) => [k, { ...v, valor_esperado: arred(v.valor_esperado) }])),
    por_etapa: [...porEtapa.values()].sort((a, b) => a.ordem - b.ordem).map(({ ordem: _o, ...r }) => ({ ...r, valor_esperado: arred(r.valor_esperado) })),
    oportunidades: filtradas.slice(0, f.limite).map((o) => ({
      titulo: o.title, empresa: o.company_name, etapa: o.stage_id ? etapa.get(o.stage_id)?.name ?? null : null,
      situacao: situacaoOportunidade(o, etapas), valor_esperado: o.expected_value,
      responsavel: nome.get(o.owner_id ?? o.created_by ?? "") || null,
      criada_em: o.created_at?.slice(0, 10), previsao_fechamento: o.expected_close_date, origem: o.source ?? null,
    })),
    listadas: Math.min(f.limite, filtradas.length),
  };
}

/** O serviço recusou o pedido por causa das ferramentas (modelo sem suporte): segue sem consultas. */
export function recusouFerramentas(status: number, mensagem: string): boolean {
  return (status === 400 || status === 404 || status === 422) && /\b(tools?|tool_choice|function[ _-]?call(ing)?|functions)\b/i.test(String(mensagem ?? ""));
}
