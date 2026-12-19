/**
 * Relatórios › Custos do sistema (só quem tem acesso ao Financeiro).
 * relatorioCustosFn junta: uso de IA medido (ai_usage_logs pela função custos_ia_uso), lançamentos
 * a pagar do Financeiro dos fornecedores de sistema e os valores informados em custos_sistema_itens.
 * salvarConfigCustosFn grava o limite de IA, a cotação e os preços. Regras em custos-sistema.ts.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertFinance } from "@/lib/finance.functions";
import {
  inicioDoMesIso,
  mesDe,
  precificarUso,
  precoDoModelo,
  projecaoDoMes,
  rotuloRecurso,
  situacaoLimite,
  somarUsd,
  tendencia,
  ultimosMeses,
  valoresDoItem,
  type ItemCusto,
  type LancamentoPago,
  type ValorMes,
} from "@/lib/custos-sistema";

const MESES = 6;

export type RelatorioCustos = {
  meses: string[];
  mesAtual: string;
  cotacao: number;
  config: {
    limiteUsd: number | null;
    avisoPct: number;
    acao: "avisar" | "pausar";
    transcricaoUsdHora: number | null;
    precos: Record<string, { entrada: number; saida: number }>;
  };
  ia: {
    porMesUsd: Record<string, number>;
    transcricaoPorMesUsd: Record<string, number>;
    transcricaoMinutosPorMes: Record<string, number>;
    chamadasPorMes: Record<string, number>;
    gastoMesUsd: number;
    projecaoUsd: number;
    mediaAnteriorUsd: number | null;
    variacaoPct: number | null;
    situacao: { nivel: string; pct: number | null; bloqueia: boolean };
    recursos: { feature: string; rotulo: string; chamadas: number; usdMes: number; usdMesAnterior: number }[];
    modelos: { model: string; provider: string; chamadas: number; entrada: number; saida: number; usd: number | null; precoConhecido: boolean }[];
    semPreco: string[];
  };
  itens: (ItemCusto & { observacao: string | null; ordem: number; valores: Record<string, ValorMes> })[];
  totalPorMes: Record<string, number>;
};

/** Lançamentos a pagar desde a data, em páginas de 1000 (limite do servidor). */
async function lancamentosAPagar(supabase: any, desde: string): Promise<{ data: any[]; error: { message: string } | null }> {
  const todos: any[] = [];
  for (let de = 0; de < 50_000; de += 1000) {
    const { data, error } = await supabase
      .from("fin_lancamentos")
      .select("contraparte, descricao, valor, valor_pago, status, competencia, vencimento")
      .eq("tipo", "pagar")
      .neq("status", "cancelado")
      .gte("vencimento", desde)
      .order("id")
      .range(de, de + 999);
    if (error) return { data: [], error };
    todos.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { data: todos, error: null };
}

export const relatorioCustosFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RelatorioCustos> => {
    const { supabase } = context as any;
    await assertFinance(supabase);
    const { configCustos, usoAgregadoDesde } = await import("@/lib/custos-ia.server");

    const agora = new Date();
    const meses = ultimosMeses(MESES, agora);
    const mesAtual = mesDe(agora);
    const desde = inicioDoMesIso(meses[0]);
    const cfg = await configCustos();

    const [uso, itensRes, lancRes] = await Promise.all([
      usoAgregadoDesde(desde),
      supabase.from("custos_sistema_itens").select("*").order("ordem").order("nome"),
      lancamentosAPagar(supabase, `${meses[0]}-01`),
    ]);
    if (itensRes.error) throw new Error(itensRes.error.message);
    if (lancRes.error) throw new Error(lancRes.error.message);

    // ---------------- IA
    const tokens = uso.filter((u) => u.feature !== "transcricao");
    const audio = uso.filter((u) => u.feature === "transcricao");
    const precificado = precificarUso(tokens, cfg.precos);
    const porMesUsd: Record<string, number> = {};
    const chamadasPorMes: Record<string, number> = {};
    const transcricaoPorMesUsd: Record<string, number> = {};
    const transcricaoMinutosPorMes: Record<string, number> = {};
    for (const mes of meses) {
      porMesUsd[mes] = somarUsd(precificado.filter((l) => l.mes === mes)).usd;
      chamadasPorMes[mes] = uso.filter((l) => l.mes === mes).reduce((s, l) => s + l.chamadas, 0);
      const min = audio.filter((l) => l.mes === mes).reduce((s, l) => s + l.minutos, 0);
      transcricaoMinutosPorMes[mes] = min;
      transcricaoPorMesUsd[mes] = cfg.transcricaoUsdHora ? (min / 60) * cfg.transcricaoUsdHora : 0;
    }
    const gastoMesUsd = (porMesUsd[mesAtual] ?? 0) + (transcricaoPorMesUsd[mesAtual] ?? 0);
    const projecaoUsd = projecaoDoMes(gastoMesUsd, agora);
    const anteriores = meses.filter((m) => m !== mesAtual).map((m) => (porMesUsd[m] ?? 0) + (transcricaoPorMesUsd[m] ?? 0));
    const tend = tendencia(projecaoUsd, anteriores.slice(-3));
    const situacao = situacaoLimite(gastoMesUsd, cfg);

    const mesAnterior = meses[meses.length - 2];
    const porRecurso = new Map<string, { chamadas: number; usdMes: number; usdMesAnterior: number }>();
    for (const l of precificado) {
      if (l.mes !== mesAtual && l.mes !== mesAnterior) continue;
      const r = porRecurso.get(l.feature) ?? { chamadas: 0, usdMes: 0, usdMesAnterior: 0 };
      if (l.mes === mesAtual) { r.chamadas += l.chamadas; r.usdMes += l.usd ?? 0; }
      else r.usdMesAnterior += l.usd ?? 0;
      porRecurso.set(l.feature, r);
    }
    for (const l of audio) {
      if (l.mes !== mesAtual && l.mes !== mesAnterior) continue;
      const r = porRecurso.get("transcricao") ?? { chamadas: 0, usdMes: 0, usdMesAnterior: 0 };
      const usd = cfg.transcricaoUsdHora ? (l.minutos / 60) * cfg.transcricaoUsdHora : 0;
      if (l.mes === mesAtual) { r.chamadas += l.chamadas; r.usdMes += usd; } else r.usdMesAnterior += usd;
      porRecurso.set("transcricao", r);
    }
    const recursos = [...porRecurso.entries()]
      .map(([feature, v]) => ({ feature, rotulo: rotuloRecurso(feature), ...v }))
      .sort((a, b) => b.usdMes - a.usdMes || b.chamadas - a.chamadas);

    const porModelo = new Map<string, RelatorioCustos["ia"]["modelos"][number]>();
    for (const l of precificado.filter((x) => x.mes === mesAtual)) {
      const k = `${l.model}|${l.provider}`;
      const r = porModelo.get(k) ?? { model: l.model, provider: l.provider, chamadas: 0, entrada: 0, saida: 0, usd: 0, precoConhecido: true };
      r.chamadas += l.chamadas; r.entrada += l.entrada; r.saida += l.saida;
      if (l.usd == null) r.precoConhecido = false; else r.usd = (r.usd ?? 0) + l.usd;
      porModelo.set(k, r);
    }
    const modelos = [...porModelo.values()].map((m) => ({ ...m, usd: m.precoConhecido ? m.usd : null }));
    const semPreco = somarUsd(precificado).semPreco;

    // ---------------- Integrações
    const lancamentos: LancamentoPago[] = (lancRes.data || []).map((l: any) => ({
      contraparte: l.contraparte,
      descricao: l.descricao,
      valor: Number(l.status === "pago" && l.valor_pago != null ? l.valor_pago : l.valor) || 0,
      mes: String(l.competencia || l.vencimento || "").slice(0, 7),
    }));
    const medidoIa: Record<string, number> = porMesUsd;
    const itens = (itensRes.data || []).map((i: any) => {
      const item: ItemCusto = {
        id: i.id, nome: i.nome, categoria: i.categoria, origem: i.origem,
        valor_mensal: i.valor_mensal == null ? null : Number(i.valor_mensal),
        moeda: i.moeda === "USD" ? "USD" : "BRL", busca_financeiro: i.busca_financeiro, ativo: !!i.ativo,
      };
      const medido = item.origem === "ia" ? medidoIa : item.origem === "transcricao" ? transcricaoPorMesUsd : {};
      return { ...item, observacao: i.observacao ?? null, ordem: Number(i.ordem ?? 100), valores: valoresDoItem(item, meses, cfg.cotacao, lancamentos, medido) };
    });
    const totalPorMes: Record<string, number> = {};
    for (const mes of meses) {
      totalPorMes[mes] = itens.filter((i) => i.ativo).reduce((s, i) => s + (i.valores[mes]?.valor ?? 0), 0);
    }

    const precos: Record<string, { entrada: number; saida: number }> = {};
    for (const m of new Set([...uso.map((u) => u.model), ...Object.keys(cfg.precos)])) {
      if (!m || audio.some((a) => a.model === m)) continue;
      const p = precoDoModelo(m, cfg.precos);
      if (p) precos[m] = p;
    }

    return {
      meses, mesAtual, cotacao: cfg.cotacao,
      config: { limiteUsd: cfg.limiteUsd, avisoPct: cfg.avisoPct, acao: cfg.acao, transcricaoUsdHora: cfg.transcricaoUsdHora, precos },
      ia: {
        porMesUsd, transcricaoPorMesUsd, transcricaoMinutosPorMes, chamadasPorMes,
        gastoMesUsd, projecaoUsd, mediaAnteriorUsd: tend.mediaAnterior, variacaoPct: tend.variacaoPct,
        situacao, recursos, modelos, semPreco,
      },
      itens,
      totalPorMes,
    };
  });

const precoSchema = z.object({ entrada: z.number().min(0).max(1000), saida: z.number().min(0).max(1000) });

export const salvarConfigCustosFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      limiteUsd: z.number().positive().max(1_000_000).nullable(),
      avisoPct: z.number().int().min(10).max(100),
      acao: z.enum(["avisar", "pausar"]),
      cotacao: z.number().positive().max(100),
      transcricaoUsdHora: z.number().min(0).max(100).nullable(),
      precos: z.record(z.string().min(1).max(120), precoSchema).optional(),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const patch: Record<string, unknown> = {
      ia_limite_mensal_usd: data.limiteUsd,
      ia_aviso_pct: data.avisoPct,
      ia_acao_no_limite: data.acao,
      cotacao_dolar: data.cotacao,
      transcricao_usd_hora: data.transcricaoUsdHora,
      updated_by: userId ?? null,
      updated_at: new Date().toISOString(),
    };
    if (data.precos) patch.precos_ia = data.precos;
    const { error } = await supabase.from("custos_config").update(patch).eq("id", 1);
    if (error) throw new Error(error.message);
    const { limparCacheCustos } = await import("@/lib/custos-ia.server");
    limparCacheCustos();
    return { ok: true };
  });
