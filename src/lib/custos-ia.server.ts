/**
 * Registro de uso e limite mensal de IA (servidor). Toda chamada de IA passa por ia.server.ts,
 * que chama registrarUsoIa depois e iaBloqueadaPeloLimite antes. O assistente (ai-assistant.server.ts)
 * e a transcrição de áudio também.
 *
 * O limite é lido de custos_config com cache de 60 s, para não consultar o banco a cada chamada.
 * Ao passar do percentual de aviso e ao chegar no limite, avisa (uma vez por mês cada) quem tem
 * acesso ao Financeiro, por notificação no sistema.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  avisoPendente,
  custoTokensUsd,
  inicioDoMesIso,
  mesDe,
  precificarUso,
  situacaoLimite,
  somarUsd,
  textoAviso,
  type AcaoNoLimite,
  type ConfigLimite,
  type PrecoModelo,
  type SituacaoLimite,
  type UsoAgregado,
} from "@/lib/custos-sistema";

const db = supabaseAdmin as any;
const CACHE_MS = 60_000;

type Config = ConfigLimite & {
  cotacao: number;
  precos: Record<string, Partial<PrecoModelo>>;
  transcricaoUsdHora: number | null;
  avisos: Record<string, { aviso?: string; limite?: string }>;
};

let cacheConfig: { em: number; cfg: Config } | null = null;
let cacheSituacao: { em: number; mes: string; gastoUsd: number; situacao: SituacaoLimite } | null = null;

export function limparCacheCustos() {
  cacheConfig = null;
  cacheSituacao = null;
}

export async function configCustos(): Promise<Config> {
  if (cacheConfig && Date.now() - cacheConfig.em < CACHE_MS) return cacheConfig.cfg;
  const { data } = await db.from("custos_config").select("*").eq("id", 1).maybeSingle();
  const cfg: Config = {
    limiteUsd: data?.ia_limite_mensal_usd == null ? null : Number(data.ia_limite_mensal_usd),
    avisoPct: Number(data?.ia_aviso_pct ?? 80),
    acao: (data?.ia_acao_no_limite === "pausar" ? "pausar" : "avisar") as AcaoNoLimite,
    cotacao: Number(data?.cotacao_dolar ?? 5.5) || 5.5,
    precos: (data?.precos_ia && typeof data.precos_ia === "object" ? data.precos_ia : {}) as Record<string, Partial<PrecoModelo>>,
    transcricaoUsdHora: data?.transcricao_usd_hora == null ? null : Number(data.transcricao_usd_hora),
    avisos: (data?.ia_avisos && typeof data.ia_avisos === "object" ? data.ia_avisos : {}) as Config["avisos"],
  };
  cacheConfig = { em: Date.now(), cfg };
  return cfg;
}

/** Uso agregado desde um instante (mês em Brasília, recurso, modelo). */
export async function usoAgregadoDesde(desdeIso: string): Promise<(UsoAgregado & { provider: string; minutos: number })[]> {
  const { data, error } = await db.rpc("custos_ia_uso", { p_desde: desdeIso });
  if (error) throw new Error(error.message);
  return (data || []).map((r: any) => ({
    mes: String(r.mes),
    feature: String(r.feature || "outros"),
    model: String(r.model || ""),
    provider: String(r.provider || ""),
    chamadas: Number(r.chamadas || 0),
    entrada: Number(r.entrada || 0),
    saida: Number(r.saida || 0),
    minutos: Number(r.minutos || 0),
  }));
}

/** Dólar gasto em IA (tokens + transcrição) no mês, com os preços configurados. */
export function gastoUsdDoUso(linhas: (UsoAgregado & { minutos: number })[], cfg: Pick<Config, "precos" | "transcricaoUsdHora">): number {
  const tokens = somarUsd(precificarUso(linhas.filter((l) => l.feature !== "transcricao"), cfg.precos)).usd;
  const minutos = linhas.filter((l) => l.feature === "transcricao").reduce((s, l) => s + l.minutos, 0);
  return tokens + (cfg.transcricaoUsdHora ? (minutos / 60) * cfg.transcricaoUsdHora : 0);
}

/** Situação do limite agora (com cache). Falha de leitura nunca bloqueia a IA. */
export async function situacaoIaAgora(): Promise<{ mes: string; gastoUsd: number; situacao: SituacaoLimite }> {
  const mes = mesDe(new Date());
  if (cacheSituacao && cacheSituacao.mes === mes && Date.now() - cacheSituacao.em < CACHE_MS) return cacheSituacao;
  try {
    const cfg = await configCustos();
    if (cfg.limiteUsd == null) {
      cacheSituacao = { em: Date.now(), mes, gastoUsd: 0, situacao: situacaoLimite(0, cfg) };
      return cacheSituacao;
    }
    const linhas = (await usoAgregadoDesde(inicioDoMesIso(mes))).filter((l) => l.mes === mes);
    const gastoUsd = gastoUsdDoUso(linhas, cfg);
    const situacao = situacaoLimite(gastoUsd, cfg);
    cacheSituacao = { em: Date.now(), mes, gastoUsd, situacao };
    void avisarSeFaltar(mes, gastoUsd, situacao, cfg).catch((e) => console.error("[custos-ia] aviso:", e?.message ?? e));
    return cacheSituacao;
  } catch (e: any) {
    console.error("[custos-ia] limite:", e?.message ?? e);
    return { mes, gastoUsd: 0, situacao: { nivel: "sem_limite", pct: null, bloqueia: false } };
  }
}

/** true quando o limite do mês foi atingido e a ação configurada é pausar. */
export async function iaBloqueadaPeloLimite(): Promise<boolean> {
  return (await situacaoIaAgora()).situacao.bloqueia;
}

async function avisarSeFaltar(mes: string, gastoUsd: number, situacao: SituacaoLimite, cfg: Config) {
  const tipo = avisoPendente(situacao, mes, cfg.avisos);
  if (!tipo) return;
  // Marca antes de avisar (outra instância pode estar fazendo o mesmo): relê e grava.
  const { data } = await db.from("custos_config").select("ia_avisos").eq("id", 1).maybeSingle();
  const avisos = (data?.ia_avisos && typeof data.ia_avisos === "object" ? data.ia_avisos : {}) as Config["avisos"];
  if (avisoPendente(situacao, mes, avisos) !== tipo) return;
  const novo = { ...avisos, [mes]: { ...(avisos[mes] ?? {}), [tipo]: new Date().toISOString() } };
  await db.from("custos_config").update({ ia_avisos: novo }).eq("id", 1);
  limparCacheCustos();
  const { data: pessoas } = await db.from("fin_acesso").select("user_id");
  const ids = (pessoas || []).map((p: any) => p.user_id).filter(Boolean);
  if (!ids.length) return;
  const t = textoAviso(tipo, gastoUsd, cfg);
  await db.from("notifications").insert(ids.map((user_id: string) => ({
    user_id,
    type: "limite_ia",
    title: `${tipo === "limite" ? "⛔" : "⚠️"} ${t.titulo}`,
    message: t.mensagem,
    metadata: { link: "/relatorios?tab=custos" },
  })));
}

/** Grava uma chamada de IA. Nunca lança: o registro não pode derrubar a chamada. */
export async function registrarUsoIa(r: {
  recurso?: string;
  modelo: string;
  provedor: string;
  entrada: number;
  saida: number;
  userId?: string | null;
  audioMinutos?: number;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const cfg = await configCustos().catch(() => null);
    const tokens = custoTokensUsd(r.modelo, r.entrada, r.saida, cfg?.precos);
    const audio = r.audioMinutos && cfg?.transcricaoUsdHora ? (r.audioMinutos / 60) * cfg.transcricaoUsdHora : 0;
    const { error } = await db.from("ai_usage_logs").insert({
      user_id: r.userId ?? null,
      feature: r.recurso || "outros",
      model: r.modelo || "",
      provider: r.provedor || "",
      input_tokens: Math.max(0, Math.round(r.entrada || 0)),
      output_tokens: Math.max(0, Math.round(r.saida || 0)),
      total_tokens: Math.max(0, Math.round((r.entrada || 0) + (r.saida || 0))),
      estimated_cost_usd: (tokens ?? 0) + audio,
      audio_minutos: Math.max(0, r.audioMinutos ?? 0),
      metadata: r.metadata ?? {},
    });
    if (error) console.error("[custos-ia] registro:", error.message);
    // O gasto mudou: a próxima verificação relê (sem esperar o cache vencer quando já está perto).
    if (cacheSituacao && cacheSituacao.situacao.nivel !== "ok") cacheSituacao = null;
  } catch (e: any) {
    console.error("[custos-ia] registro:", e?.message ?? e);
  }
}
