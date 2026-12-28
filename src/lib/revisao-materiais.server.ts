/**
 * Revisão de materiais (só servidor): manda a mesma arte e o mesmo pedido ao Claude (camada iaChat), ao ChatGPT
 * (API da OpenAI), ao Muse (Meta, pela OpenRouter) e ao Manus (tarefa assíncrona da API v2) e grava cada resposta
 * em revisao_materiais_respostas. Claude/ChatGPT/Muse rodam em segundo plano no próprio servidor; o Manus é
 * conferido quando a tela pede (atualizarManus). Chaves: variáveis do servidor ou integracoes_segredos
 * (Configurações › Integrações › Revisão de materiais). Regras puras em revisao-materiais.ts.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { iaChat, iaConfigurada } from "@/lib/ia.server";
import { iaBloqueadaPeloLimite, registrarUsoIa } from "@/lib/custos-ia.server";
import { custoTokensUsd, ERRO_LIMITE_IA } from "@/lib/custos-sistema";
import { ESQUEMA_RESULTADO, lerResultado, lerTarefaManus, pedidoRevisao, type Provedor } from "@/lib/revisao-materiais";

const db: any = supabaseAdmin;
const BUCKET = "revisao-materiais";
const RECURSO = "revisao_materiais";

export const CHAVES_REVISAO = ["OPENAI_API_KEY", "OPENAI_MODELO", "OPENROUTER_API_KEY", "MUSE_MODELO", "MANUS_API_KEY", "MANUS_PERFIL"] as const;
export const MODELO_OPENAI_PADRAO = "gpt-5";
export const MODELO_MUSE_PADRAO = "meta/muse-spark-1.3";
export const PERFIL_MANUS_PADRAO = "standard";
export const PERFIS_MANUS = ["lite", "standard", "max"] as const;

export type ConfigRevisao = {
  openai: { chave: string; modelo: string; origem: "ambiente" | "integracoes" } | null;
  muse: { chave: string; modelo: string; origem: "ambiente" | "integracoes" } | null;
  manus: { chave: string; perfil: string; origem: "ambiente" | "integracoes" } | null;
  claude: boolean;
};

let cache: { em: number; cfg: ConfigRevisao } | null = null;
export function limparCacheRevisao() { cache = null; }

export async function configRevisao(): Promise<ConfigRevisao> {
  if (cache && Date.now() - cache.em < 60_000) return cache.cfg;
  const amb: Record<string, string> = {};
  const salvo: Record<string, string> = {};
  for (const k of CHAVES_REVISAO) if (process.env[k]?.trim()) amb[k] = process.env[k]!.trim();
  try {
    const { data } = await db.from("integracoes_segredos").select("chave, valor").in("chave", CHAVES_REVISAO as unknown as string[]);
    for (const r of (data ?? []) as { chave: string; valor: string }[]) if (r.valor?.trim()) salvo[r.chave] = r.valor.trim();
  } catch { /* só ambiente */ }
  const v = (k: string) => amb[k] || salvo[k] || "";
  const origem = (k: string) => (amb[k] ? "ambiente" : "integracoes") as "ambiente" | "integracoes";
  const cfg: ConfigRevisao = {
    openai: v("OPENAI_API_KEY") ? { chave: v("OPENAI_API_KEY"), modelo: v("OPENAI_MODELO") || MODELO_OPENAI_PADRAO, origem: origem("OPENAI_API_KEY") } : null,
    muse: v("OPENROUTER_API_KEY") ? { chave: v("OPENROUTER_API_KEY"), modelo: v("MUSE_MODELO") || MODELO_MUSE_PADRAO, origem: origem("OPENROUTER_API_KEY") } : null,
    manus: v("MANUS_API_KEY") ? { chave: v("MANUS_API_KEY"), perfil: v("MANUS_PERFIL") || PERFIL_MANUS_PADRAO, origem: origem("MANUS_API_KEY") } : null,
    claude: iaConfigurada(),
  };
  cache = { em: Date.now(), cfg };
  return cfg;
}

export function provedoresDisponiveis(cfg: ConfigRevisao): Provedor[] {
  return [cfg.claude && "claude", cfg.openai && "chatgpt", cfg.muse && "muse", cfg.manus && "manus"].filter(Boolean) as Provedor[];
}

// ------------------------------------------------------------------ chamadas

type Arquivo = { dataUri: string; mime: string; nome: string };
type Saida = { ok: boolean; texto: string; modelo: string; custo: number | null; erro?: string; externoId?: string; externoUrl?: string; creditos?: number | null };

const comTempo = async (url: string, init: RequestInit, ms: number) => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); }
  finally { clearTimeout(t); }
};
const erroDe = (e: unknown, quem: string) => (e instanceof Error && e.name === "AbortError" ? `${quem} não respondeu a tempo` : e instanceof Error ? e.message : String(e));

function parteArquivo(a: Arquivo): any {
  return a.mime === "application/pdf"
    ? { type: "file", file: { filename: a.nome || "material.pdf", file_data: a.dataUri } }
    : { type: "image_url", image_url: { url: a.dataUri, detail: "high" } };
}

async function chamarClaude(pedido: string, a: Arquivo): Promise<Saida> {
  const r = await iaChat({
    nivel: "forte", json: true, maxTokens: 6000, recurso: RECURSO,
    mensagens: [{ role: "user", content: [{ type: "text", text: pedido }, { type: "image_url", image_url: { url: a.dataUri } }] }],
  });
  const custo = r.entrada || r.saida ? custoTokensUsd(r.modelo, r.entrada, r.saida) : null;
  return { ok: r.ok, texto: r.texto, modelo: r.modelo, custo, erro: r.erro };
}

/** ChatGPT (OpenAI) e Muse (OpenRouter) falam o mesmo formato de chat completions. */
async function chamarCompletions(p: { url: string; chave: string; modelo: string; provedorUso: string; quem: string; jsonNativo: boolean; extras?: Record<string, string> }, pedido: string, a: Arquivo): Promise<Saida> {
  if (await iaBloqueadaPeloLimite()) return { ok: false, texto: "", modelo: p.modelo, custo: null, erro: ERRO_LIMITE_IA };
  const corpo: Record<string, unknown> = {
    model: p.modelo,
    messages: [{ role: "user", content: [{ type: "text", text: pedido }, parteArquivo(a)] }],
  };
  // OpenAI conta o raciocínio no limite (max_completion_tokens); a OpenRouter usa max_tokens.
  if (p.provedorUso === "openai") corpo.max_completion_tokens = 16000;
  else corpo.max_tokens = 8000;
  if (p.jsonNativo) corpo.response_format = { type: "json_object" };
  try {
    const res = await comTempo(p.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${p.chave}`, "Content-Type": "application/json", ...(p.extras ?? {}) },
      body: JSON.stringify(corpo),
    }, 240_000);
    const json: any = await res.json().catch(() => ({}));
    const entrada = Number(json?.usage?.prompt_tokens ?? 0);
    const saida = Number(json?.usage?.completion_tokens ?? 0);
    const modelo = String(json?.model || p.modelo);
    if (entrada || saida) void registrarUsoIa({ recurso: RECURSO, modelo: p.modelo, provedor: p.provedorUso, entrada, saida });
    const custo = typeof json?.usage?.cost === "number" ? json.usage.cost : entrada || saida ? custoTokensUsd(p.modelo, entrada, saida) : null;
    if (!res.ok) {
      const m = json?.error?.message || `erro ${res.status}`;
      return { ok: false, texto: "", modelo, custo, erro: res.status === 401 ? `${p.quem} recusou a chave (${m})` : res.status === 402 || res.status === 429 ? `${p.quem} sem crédito ou no limite agora (${m})` : `${p.quem}: ${m}` };
    }
    return { ok: true, texto: String(json?.choices?.[0]?.message?.content ?? ""), modelo, custo };
  } catch (e) {
    return { ok: false, texto: "", modelo: p.modelo, custo: null, erro: erroDe(e, p.quem) };
  }
}

const MANUS = "https://api.manus.ai/v2";

async function manusGet(chave: string, rota: string): Promise<any> {
  const res = await comTempo(`${MANUS}/${rota}`, { headers: { "x-manus-api-key": chave } }, 30_000);
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) throw new Error(json?.error?.message || `Manus respondeu ${res.status}`);
  return json;
}

async function criarTarefaManus(chave: string, perfil: string, titulo: string, pedido: string, a: Arquivo): Promise<Saida> {
  try {
    const res = await comTempo(`${MANUS}/task.create`, {
      method: "POST",
      headers: { "x-manus-api-key": chave, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: { content: [{ type: "text", text: pedido }, { type: "file", file_data: a.dataUri, filename: a.nome || "material" }] },
        agent_profile: perfil,
        title: `Revisão: ${titulo}`.slice(0, 120),
        interactive_mode: false,
        structured_output_schema: ESQUEMA_RESULTADO,
      }),
    }, 60_000);
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false || !json?.task_id) {
      const m = json?.error?.message || `erro ${res.status}`;
      return { ok: false, texto: "", modelo: `manus ${perfil}`, custo: null, erro: res.status === 401 ? `o Manus recusou a chave (${m})` : `Manus: ${m}` };
    }
    return { ok: true, texto: "", modelo: `manus ${perfil}`, custo: null, externoId: String(json.task_id), externoUrl: json.task_url ?? null };
  } catch (e) {
    return { ok: false, texto: "", modelo: `manus ${perfil}`, custo: null, erro: erroDe(e, "o Manus") };
  }
}

/** Confere no Manus as tarefas desta revisão que ainda estão rodando e grava as que terminaram. */
export async function atualizarManus(revisaoId: string): Promise<void> {
  const cfg = await configRevisao();
  if (!cfg.manus) return;
  const { data: linhas } = await db.from("revisao_materiais_respostas").select("id, externo_id").eq("revisao_id", revisaoId).eq("provedor", "manus").eq("status", "rodando");
  for (const l of (linhas ?? []) as { id: string; externo_id: string | null }[]) {
    if (!l.externo_id) continue;
    try {
      const id = encodeURIComponent(l.externo_id);
      const [det, msgs] = await Promise.all([manusGet(cfg.manus.chave, `task.detail?task_id=${id}`), manusGet(cfg.manus.chave, `task.listMessages?task_id=${id}&order=desc&limit=50`)]);
      const lido = lerTarefaManus(msgs?.messages ?? [], det?.task?.status);
      const creditos = Number.isFinite(Number(det?.task?.credit_usage)) ? Number(det.task.credit_usage) : null;
      if (lido.situacao === "rodando") { if (creditos != null) await db.from("revisao_materiais_respostas").update({ creditos }).eq("id", l.id); continue; }
      const resultado = lido.situacao === "concluido" ? lerResultado(lido.resultado ?? lido.texto) : null;
      await db.from("revisao_materiais_respostas").update({
        status: resultado ? "concluido" : "erro",
        resultado, texto: lido.texto.slice(0, 20000) || null, creditos,
        erro: resultado ? null : lido.situacao === "aguardando" ? "o Manus parou pedindo uma confirmação: abra a tarefa no Manus" : lido.erro ?? "a resposta do Manus não veio no formato pedido",
        concluido_em: new Date().toISOString(),
      }).eq("id", l.id);
    } catch (e) {
      console.error("[revisao] manus", erroDe(e, "o Manus"));
    }
  }
}

// ------------------------------------------------------------------ revisão

async function lerArquivo(path: string, mime: string, nome: string): Promise<Arquivo> {
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`Não consegui ler o arquivo da revisão (${error?.message ?? "vazio"}).`);
  const b64 = Buffer.from(await data.arrayBuffer()).toString("base64");
  return { dataUri: `data:${mime};base64,${b64}`, mime, nome };
}

async function gravar(revisaoId: string, provedor: Provedor, s: Saida) {
  const resultado = s.ok ? lerResultado(s.texto) : null;
  const terminouManus = provedor === "manus" && s.ok;
  await db.from("revisao_materiais_respostas").update({
    modelo: s.modelo || null,
    status: terminouManus ? "rodando" : resultado ? "concluido" : "erro",
    resultado: terminouManus ? null : resultado,
    texto: s.texto ? s.texto.slice(0, 20000) : null,
    erro: terminouManus || resultado ? null : s.erro ?? "a resposta não veio no formato pedido",
    custo_usd: s.custo,
    externo_id: s.externoId ?? null,
    externo_url: s.externoUrl ?? null,
    concluido_em: terminouManus ? null : new Date().toISOString(),
  }).eq("revisao_id", revisaoId).eq("provedor", provedor);
}

/**
 * Abre uma resposta "rodando" por IA pedida e dispara as chamadas em segundo plano. Devolve as IAs que
 * começaram e as que ficaram de fora (sem chave). Rodar de novo uma IA reaproveita a linha dela.
 */
export async function iniciarRevisao(revisaoId: string, pedidas: Provedor[]): Promise<{ iniciadas: Provedor[]; semChave: Provedor[] }> {
  const { data: rev, error } = await db.from("revisao_materiais").select("*").eq("id", revisaoId).maybeSingle();
  if (error || !rev) throw new Error("Revisão não encontrada.");
  const cfg = await configRevisao();
  const disponiveis = provedoresDisponiveis(cfg);
  const iniciadas = pedidas.filter((p) => disponiveis.includes(p));
  const semChave = pedidas.filter((p) => !disponiveis.includes(p));
  if (!iniciadas.length) return { iniciadas, semChave };
  const agora = new Date().toISOString();
  await db.from("revisao_materiais_respostas").upsert(
    iniciadas.map((provedor) => ({ revisao_id: revisaoId, provedor, status: "rodando", resultado: null, texto: null, erro: null, custo_usd: null, creditos: null, externo_id: null, externo_url: null, iniciado_em: agora, concluido_em: null })),
    { onConflict: "revisao_id,provedor" },
  );
  const { data: conf } = await db.from("revisao_materiais_config").select("regras_marca, dados_corretos").eq("id", 1).maybeSingle();
  const pedido = pedidoRevisao({ titulo: rev.titulo, contexto: rev.contexto, verificacoes: rev.verificacoes ?? [], regrasMarca: conf?.regras_marca, dadosCorretos: conf?.dados_corretos });

  void (async () => {
    let arq: Arquivo;
    try { arq = await lerArquivo(rev.ia_path, rev.ia_mime, rev.arquivo_nome); }
    catch (e) {
      for (const p of iniciadas) await gravar(revisaoId, p, { ok: false, texto: "", modelo: "", custo: null, erro: erroDe(e, "o arquivo") });
      return;
    }
    await Promise.allSettled(iniciadas.map(async (p) => {
      let s: Saida;
      try {
        s = p === "claude" ? await chamarClaude(pedido, arq)
          : p === "chatgpt" ? await chamarCompletions({ url: "https://api.openai.com/v1/chat/completions", chave: cfg.openai!.chave, modelo: cfg.openai!.modelo, provedorUso: "openai", quem: "a OpenAI", jsonNativo: true }, pedido, arq)
          : p === "muse" ? await chamarCompletions({ url: "https://openrouter.ai/api/v1/chat/completions", chave: cfg.muse!.chave, modelo: cfg.muse!.modelo, provedorUso: "openrouter", quem: "a OpenRouter (Muse)", jsonNativo: false, extras: { "X-Title": "Gestao Online - Revisao de materiais" } }, pedido, arq)
          : await criarTarefaManus(cfg.manus!.chave, cfg.manus!.perfil, rev.titulo, pedido, arq);
      } catch (e) {
        s = { ok: false, texto: "", modelo: "", custo: null, erro: erroDe(e, p) };
      }
      await gravar(revisaoId, p, s);
    }));
  })().catch((e) => console.error("[revisao] fundo", e));

  return { iniciadas, semChave };
}

// ------------------------------------------------------------------ teste das chaves

/**
 * Confere uma chave sem gastar análise: lista de modelos (OpenAI/OpenRouter/Anthropic) ou de tarefas (Manus).
 * Só 401/403 contam como chave recusada; outro erro do serviço vem com o motivo.
 */
export async function testarChave(qual: Provedor): Promise<{ ok: boolean; erro: string | null }> {
  const cfg = await configRevisao();
  const ler = async (res: Response) => {
    if (res.ok) return { ok: true, erro: null };
    const j: any = await res.json().catch(() => ({}));
    const m = j?.error?.message || j?.message || "";
    if (res.status === 401 || res.status === 403) return { ok: false, erro: `chave recusada${m ? ` (${m})` : ""}` };
    return { ok: false, erro: `o serviço respondeu ${res.status}${m ? ` (${m})` : ""}` };
  };
  try {
    if (qual === "claude") {
      const chave = String(process.env.ANTHROPIC_API_KEY ?? "").trim();
      if (!chave) return cfg.claude ? { ok: true, erro: null } : { ok: false, erro: "sem chave da Anthropic no servidor" };
      return ler(await comTempo("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": chave, "anthropic-version": "2023-06-01" } }, 20_000));
    }
    if (qual === "manus") {
      if (!cfg.manus) return { ok: false, erro: "sem chave" };
      const res = await comTempo(`${MANUS}/task.list?limit=1`, { headers: { "x-manus-api-key": cfg.manus.chave } }, 20_000);
      // 400 = a chave passou e só o pedido de lista foi recusado: conta como conectado.
      if (res.status === 400) return { ok: true, erro: null };
      return ler(res);
    }
    const c = qual === "chatgpt" ? cfg.openai : cfg.muse;
    if (!c) return { ok: false, erro: "sem chave" };
    const url = qual === "chatgpt" ? "https://api.openai.com/v1/models" : "https://openrouter.ai/api/v1/key";
    return ler(await comTempo(url, { headers: { Authorization: `Bearer ${c.chave}` } }, 20_000));
  } catch (e) {
    return { ok: false, erro: erroDe(e, NOME[qual]) };
  }
}

const NOME: Record<Provedor, string> = { claude: "a Anthropic", chatgpt: "a OpenAI", muse: "a OpenRouter", manus: "o Manus" };
