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
import { salaParaManus, textoParaManus, notaAudio,
  destinoMuse, ESQUEMA_RESULTADO, lerResultado, lerTarefaManus, notaMedia, notaVideo, pedidoConversa, pedidoCurtoManus, pedidoSala, pedidoRevisao, respostaManusDesde, iasDaVez, PROVEDORES, salasMencionadas, type RespostaRodada, type SalaConvidada, textoDaConversa, transcricaoConversa,
  type MensagemConversa, type PendenciaConversa, type Provedor, type SalaContexto,
} from "@/lib/revisao-materiais";

const db: any = supabaseAdmin;
const BUCKET = "revisao-materiais";
const RECURSO = "revisao_materiais";
const RECURSO_CONVERSA = "revisao_materiais_conversa";
const RECURSO_MANUS = "revisao_materiais_manus";
const RECURSO_SALA = "revisao_materiais_sala";

export const CHAVES_REVISAO = ["OPENAI_API_KEY", "OPENAI_MODELO", "OPENROUTER_API_KEY", "MUSE_MODELO", "MUSE_URL", "MANUS_API_KEY", "MANUS_PERFIL"] as const;
export const MODELO_OPENAI_PADRAO = "gpt-6.2-sol";
/** Modelos que a OpenAI desligou: se a configuração ainda tiver um deles, usa o padrão atual. */
const MODELOS_OPENAI_DESLIGADOS = new Set(["gpt-5", "gpt-5-2025-08-07"]);
export function modeloOpenAi(m: string | null | undefined): string {
  const x = String(m ?? "").trim();
  return !x || MODELOS_OPENAI_DESLIGADOS.has(x) ? MODELO_OPENAI_PADRAO : x;
}
export const MODELO_MUSE_PADRAO = "meta/muse-spark-1.3";
export const PERFIL_MANUS_PADRAO = "standard";
export const PERFIS_MANUS = ["lite", "standard", "max"] as const;

export type ConfigRevisao = {
  openai: { chave: string; modelo: string; origem: "ambiente" | "integracoes" } | null;
  muse: ({ chave: string; modelo: string; origem: "ambiente" | "integracoes" } & ReturnType<typeof destinoMuse>) | null;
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
    openai: v("OPENAI_API_KEY") ? { chave: v("OPENAI_API_KEY"), modelo: modeloOpenAi(v("OPENAI_MODELO")), origem: origem("OPENAI_API_KEY") } : null,
    // A chave do Muse pode ser da OpenRouter ("sk-or-…") ou da própria Meta ("LLM_…"): destinoMuse escolhe o endereço.
    muse: v("OPENROUTER_API_KEY") ? { chave: v("OPENROUTER_API_KEY"), origem: origem("OPENROUTER_API_KEY"), ...destinoMuse(v("OPENROUTER_API_KEY"), v("MUSE_MODELO") || MODELO_MUSE_PADRAO, v("MUSE_URL") || undefined) } : null,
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

async function chamarClaude(pedido: string, arquivos: Arquivo[], json = true, recurso = RECURSO): Promise<Saida> {
  const r = await iaChat({
    nivel: "forte", json, maxTokens: 6000, recurso,
    mensagens: [{ role: "user", content: [{ type: "text", text: pedido }, ...arquivos.map((a) => ({ type: "image_url" as const, image_url: { url: a.dataUri } }))] }],
  });
  const custo = r.entrada || r.saida ? custoTokensUsd(r.modelo, r.entrada, r.saida) : null;
  return { ok: r.ok, texto: r.texto, modelo: r.modelo, custo, erro: r.erro };
}

/** ChatGPT (OpenAI) e Muse (OpenRouter) falam o mesmo formato de chat completions. */
async function chamarCompletions(p: { url: string; chave: string; modelo: string; provedorUso: string; quem: string; jsonNativo: boolean; extras?: Record<string, string>; recurso?: string; videos?: string[] }, pedido: string, arquivos: Arquivo[]): Promise<Saida> {
  if (await iaBloqueadaPeloLimite()) return { ok: false, texto: "", modelo: p.modelo, custo: null, erro: ERRO_LIMITE_IA };
  const corpo: Record<string, unknown> = {
    model: p.modelo,
    messages: [{ role: "user", content: [{ type: "text", text: pedido }, ...arquivos.map(parteArquivo), ...(p.videos ?? []).map((url) => ({ type: "video_url", video_url: { url } }))] }],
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
    if (entrada || saida) void registrarUsoIa({ recurso: p.recurso ?? RECURSO, modelo: p.modelo, provedor: p.provedorUso, entrada, saida });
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

/**
 * ChatGPT/Muse numa sala: com o login de quem perguntou, podem consultar o sistema (mesmas consultas do Claude);
 * sem login ou quando o modelo não aceita ferramentas, seguem como antes.
 */
async function completionsSala(p: Parameters<typeof chamarCompletions>[0], pedido: string, arquivos: Arquivo[], usuario?: { token: string; userId: string }): Promise<Saida> {
  if (usuario) {
    const { completionsComConsultas } = await import("@/lib/revisao-consultas.server");
    const partes = [{ type: "text", text: pedido }, ...arquivos.map(parteArquivo), ...(p.videos ?? []).map((url) => ({ type: "video_url", video_url: { url } }))];
    const r = await completionsComConsultas({ url: p.url, chave: p.chave, modelo: p.modelo, provedorUso: p.provedorUso, quem: p.quem, extras: p.extras, recurso: p.recurso ?? RECURSO, partes, usuario });
    if (!r.semFerramentas) return { ok: r.ok, texto: r.texto, modelo: r.modelo, custo: r.custo, erro: r.erro };
  }
  return chamarCompletions(p, pedido, arquivos);
}

const MANUS = "https://api.manus.ai/v2";
const parteManus = (a: Arquivo) => ({ type: "file", file_data: a.dataUri, filename: a.nome || "material" });

/** Link de 1 h para a OpenRouter (Muse) baixar o vídeo do bucket. */
async function linkAssinado(path: string): Promise<string | null> {
  const { data } = await db.storage.from(BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

/** Sobe o vídeo para o Manus (file.upload + PUT no link dele, até 512 MB) e devolve a parte de arquivo da mensagem. */
async function videoParaManus(chave: string, path: string, nome: string): Promise<any | null> {
  try {
    const { data } = await db.storage.from(BUCKET).download(path);
    if (!data) return null;
    const res = await comTempo(`${MANUS}/file.upload`, {
      method: "POST", headers: { "x-manus-api-key": chave, "Content-Type": "application/json" }, body: JSON.stringify({ filename: nome || "video.mp4" }),
    }, 30_000);
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok || !j?.upload_url || !j?.file?.id) return null;
    const put = await comTempo(j.upload_url, { method: "PUT", body: await data.arrayBuffer() }, 180_000);
    return put.ok ? { type: "file", file_id: j.file.id } : null;
  } catch (e) {
    console.error("[revisao] video manus", erroDe(e, "o Manus"));
    return null;
  }
}

const ehVideoMime = (m: string | null | undefined) => String(m ?? "").startsWith("video/");
const ehAudioMime = (m: string | null | undefined) => String(m ?? "").startsWith("audio/");

/**
 * Áudio anexado no chat: as IAs não ouvem, então o servidor transcreve (mesmo serviço do WhatsApp) uma vez,
 * guarda em anexo_transcricao e devolve o aviso para o pedido. Sem áudio, devolve "".
 */
async function notaDoAudio(msg: any): Promise<string> {
  if (!ehAudioMime(msg?.anexo_mime) || !msg?.anexo_path) return "";
  if (msg.anexo_transcricao) return notaAudio({ nome: msg.anexo_nome, transcricao: msg.anexo_transcricao });
  const { transcreverAudioDetalhe } = await import("@/lib/transcricao.server");
  const url = await linkAssinado(msg.anexo_path);
  const r = url ? await transcreverAudioDetalhe(url) : { texto: null, erro: "não consegui abrir o áudio" };
  if (r.texto) {
    msg.anexo_transcricao = r.texto;
    await db.from("revisao_materiais_mensagens").update({ anexo_transcricao: r.texto }).eq("id", msg.id);
  }
  return notaAudio({ nome: msg.anexo_nome, transcricao: r.texto, erro: r.erro });
}

async function manusGet(chave: string, rota: string): Promise<any> {
  const res = await comTempo(`${MANUS}/${rota}`, { headers: { "x-manus-api-key": chave } }, 30_000);
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) throw new Error(json?.error?.message || `Manus respondeu ${res.status}`);
  return json;
}

async function criarTarefaManus(chave: string, perfil: string, titulo: string, pedido: string, arquivos: Arquivo[], comEsquema = true, extras: any[] = []): Promise<Saida> {
  try {
    const res = await comTempo(`${MANUS}/task.create`, {
      method: "POST",
      headers: { "x-manus-api-key": chave, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: { content: [{ type: "text", text: textoParaManus(pedido) }, ...arquivos.map(parteManus), ...extras] },
        agent_profile: perfil,
        title: `Revisão: ${titulo}`.slice(0, 120),
        interactive_mode: false,
        ...(comEsquema ? { structured_output_schema: ESQUEMA_RESULTADO } : {}),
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
      usoManus(cfg.manus.perfil, creditos, { revisao_id: revisaoId, etapa: "analise" });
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

/** Nome e descrição da sala (projeto) a que a revisão pertence, para irem no pedido. */
async function salaDe(salaId: string | null | undefined): Promise<SalaContexto | null> {
  if (!salaId) return null;
  const [{ data }, contextoGeral] = await Promise.all([
    db.from("revisao_salas").select("nome, descricao").eq("id", salaId).maybeSingle(),
    contextoGeralDaEmpresa(),
  ]);
  return data ? { nome: data.nome, descricao: data.descricao, contextoGeral } : null;
}

/** Texto da aba Contexto geral: vai antes da descrição em todas as salas. */
async function contextoGeralDaEmpresa(): Promise<string> {
  const { data } = await db.from("revisao_materiais_config").select("contexto_geral").eq("id", 1).maybeSingle();
  return String((data as any)?.contexto_geral ?? "");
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
  const sala = await salaDe(rev.sala_id);
  const pedido = pedidoRevisao({ titulo: rev.titulo, contexto: rev.contexto, verificacoes: rev.verificacoes ?? [], regrasMarca: conf?.regras_marca, dadosCorretos: conf?.dados_corretos, sala });
  // Manus: mesma revisão, com a descrição da sala primeiro e o contexto geral resumido (limite de ~5 mil tokens).
  const pedidoManus = sala ? pedidoRevisao({ titulo: rev.titulo, contexto: rev.contexto, verificacoes: rev.verificacoes ?? [], regrasMarca: conf?.regras_marca, dadosCorretos: conf?.dados_corretos, sala: salaParaManus(sala) }) : pedido;

  void (async () => {
    let arq: Arquivo;
    try { arq = await lerArquivo(rev.ia_path, rev.ia_mime, rev.arquivo_nome); }
    catch (e) {
      for (const p of iniciadas) await gravar(revisaoId, p, { ok: false, texto: "", modelo: "", custo: null, erro: erroDe(e, "o arquivo") });
      return;
    }
    const video = ehVideoMime(rev.arquivo_mime);
    await Promise.allSettled(iniciadas.map(async (p) => {
      let s: Saida;
      // Vídeo: Claude e ChatGPT conferem a folha de quadros; Muse e Manus recebem também o vídeo.
      const recebeVideo = video && ((p === "muse" && !!cfg.muse?.recebeVideo) || p === "manus");
      const base = p === "manus" ? pedidoManus : pedido;
      const pedidoP = video ? `${base}\n\n${notaVideo({ duracao: rev.video_duracao, recebeVideo })}` : base;
      try {
        s = p === "claude" ? await chamarClaude(pedidoP, [arq])
          : p === "chatgpt" ? await chamarCompletions({ url: "https://api.openai.com/v1/chat/completions", chave: cfg.openai!.chave, modelo: cfg.openai!.modelo, provedorUso: "openai", quem: "a OpenAI", jsonNativo: true }, pedidoP, [arq])
          : p === "muse" ? await chamarCompletions({ url: cfg.muse!.url, chave: cfg.muse!.chave, modelo: cfg.muse!.modelo, provedorUso: cfg.muse!.fonte === "meta" ? "meta" : "openrouter", quem: cfg.muse!.quem, jsonNativo: false, extras: { "X-Title": "Gestao Online - Revisao de materiais" }, videos: video && cfg.muse!.recebeVideo ? [await linkAssinado(rev.arquivo_path)].filter(Boolean) as string[] : [] }, pedidoP, [arq])
          : await criarTarefaManus(cfg.manus!.chave, cfg.manus!.perfil, rev.titulo, pedidoP, [arq], true, video ? [await videoParaManus(cfg.manus!.chave, rev.arquivo_path, rev.arquivo_nome)].filter(Boolean) : []);
      } catch (e) {
        s = { ok: false, texto: "", modelo: "", custo: null, erro: erroDe(e, p) };
      }
      await gravar(revisaoId, p, s);
    }));
  })().catch((e) => console.error("[revisao] fundo", e));

  return { iniciadas, semChave };
}

// ------------------------------------------------------------------ conversa com as IAs

const MAX_TRANSCRICAO = 12_000;

/**
 * O Manus cobra em créditos, não em tokens: cada tarefa ou resposta que termina vira uma chamada em ai_usage_logs
 * (Relatórios › Custos do sistema), sem valor em US$, com os créditos acumulados da tarefa em metadata.
 */
function usoManus(perfil: string, creditos: number | null, extra: Record<string, unknown>) {
  void registrarUsoIa({ recurso: RECURSO_MANUS, modelo: `manus-${perfil}`, provedor: "manus", entrada: 0, saida: 0, metadata: { ...extra, creditos_tarefa: creditos } });
}

/**
 * Faz as IAs escolhidas responderem a uma mensagem da equipe na conversa da revisão. Cada uma recebe a peça original,
 * o anexo desta mensagem (se houver), a própria análise inicial, as pendências e a conversa até aqui. O Manus continua
 * na mesma tarefa da análise (task.sendMessage) e é conferido depois, como na análise.
 */
export async function responderConversa(revisaoId: string, mensagemId: string, pedidas: Provedor[]): Promise<{ iniciadas: Provedor[]; semChave: Provedor[] }> {
  const [{ data: rev }, { data: msg }] = await Promise.all([
    db.from("revisao_materiais").select("*").eq("id", revisaoId).maybeSingle(),
    db.from("revisao_materiais_mensagens").select("*").eq("id", mensagemId).eq("revisao_id", revisaoId).maybeSingle(),
  ]);
  if (!rev || !msg || msg.autor !== "pessoa") throw new Error("Mensagem não encontrada.");
  const cfg = await configRevisao();
  const disponiveis = provedoresDisponiveis(cfg);
  const iniciadas = pedidas.filter((p) => disponiveis.includes(p));
  const semChave = pedidas.filter((p) => !disponiveis.includes(p));
  if (!iniciadas.length) return { iniciadas, semChave };

  const salaRev = await salaDe(rev.sala_id);
  const [{ data: mensagens }, { data: pendencias }, { data: respostas }] = await Promise.all([
    db.from("revisao_materiais_mensagens").select("autor, autor_nome, texto, anexo_nome, anexo_transcricao, status, created_at").eq("revisao_id", revisaoId).lte("created_at", msg.created_at).order("created_at"),
    db.from("revisao_materiais_pendencias").select("texto, status, categoria, conferido_nome").eq("revisao_id", revisaoId).order("created_at"),
    db.from("revisao_materiais_respostas").select("provedor, resultado, externo_id").eq("revisao_id", revisaoId),
  ]);
  const { data: criadas } = await db.from("revisao_materiais_mensagens").insert(
    iniciadas.map((autor) => ({ revisao_id: revisaoId, autor, status: "rodando", responde_a: mensagemId })),
  ).select("id, autor, created_at");
  const linha = new Map<string, { id: string; created_at: string }>(((criadas ?? []) as any[]).map((c) => [c.autor, c]));
  const participantes = [...new Set([...(rev.provedores ?? []), ...iniciadas])] as Provedor[];
  const transcricao = transcricaoConversa((mensagens ?? []) as MensagemConversa[]).slice(-MAX_TRANSCRICAO);
  const pend = (pendencias ?? []) as PendenciaConversa[];

  void (async () => {
    const arquivos: Arquivo[] = [];
    try {
      arquivos.push(await lerArquivo(rev.ia_path, rev.ia_mime, rev.arquivo_nome));
      if (msg.anexo_ia_path) arquivos.push(await lerArquivo(msg.anexo_ia_path, msg.anexo_ia_mime || msg.anexo_mime, msg.anexo_nome || "anexo"));
    } catch (e) {
      for (const p of iniciadas) await gravarMensagem(linha.get(p)?.id, { ok: false, texto: "", modelo: "", custo: null, erro: erroDe(e, "o arquivo") });
      return;
    }
    const anexo = msg.anexo_ia_path ? arquivos.slice(1) : [];
    const audio = await notaDoAudio(msg).catch((e) => notaAudio({ nome: msg.anexo_nome, transcricao: null, erro: e?.message }));
    await Promise.allSettled(iniciadas.map(async (p) => {
      const analise = ((respostas ?? []) as any[]).find((r) => r.provedor === p);
      const instrucoes = pedidoConversa({ provedor: p, titulo: rev.titulo, participantes, minhaAnalise: analise?.resultado ? lerResultado(analise.resultado) : null, pendencias: pend, temAnexoNovo: !!anexo.length, sala: salaRev });
      // Vídeo na peça ou no anexo: Muse e Manus recebem o vídeo do anexo; todos recebem as folhas de quadros.
      const recebeVideo = (p === "muse" && !!cfg.muse?.recebeVideo) || p === "manus";
      const notas = [
        ehVideoMime(rev.arquivo_mime) ? notaVideo({ duracao: rev.video_duracao, recebeVideo: false }) : "",
        ehVideoMime(msg.anexo_mime) ? notaVideo({ duracao: msg.anexo_video_duracao, recebeVideo, doAnexo: true }) : "",
        audio,
      ].filter(Boolean).join("\n");
      const pedido = `${instrucoes}${notas ? `\n${notas}` : ""}\n\nConversa até agora:\n${transcricao}`;
      const videoAnexo = ehVideoMime(msg.anexo_mime) && msg.anexo_path ? msg.anexo_path : null;
      let s: Saida;
      try {
        s = p === "claude" ? await chamarClaude(pedido, arquivos, false, RECURSO_CONVERSA)
          : p === "chatgpt" ? await chamarCompletions({ url: "https://api.openai.com/v1/chat/completions", chave: cfg.openai!.chave, modelo: cfg.openai!.modelo, provedorUso: "openai", quem: "a OpenAI", jsonNativo: false, recurso: RECURSO_CONVERSA }, pedido, arquivos)
          : p === "muse" ? await chamarCompletions({ url: cfg.muse!.url, chave: cfg.muse!.chave, modelo: cfg.muse!.modelo, provedorUso: cfg.muse!.fonte === "meta" ? "meta" : "openrouter", quem: cfg.muse!.quem, jsonNativo: false, extras: { "X-Title": "Gestao Online - Revisao de materiais" }, recurso: RECURSO_CONVERSA, videos: videoAnexo && cfg.muse!.recebeVideo ? [await linkAssinado(videoAnexo)].filter(Boolean) as string[] : [] }, pedido, arquivos)
          : await (async () => {
            const extras = videoAnexo ? [await videoParaManus(cfg.manus!.chave, videoAnexo, msg.anexo_nome || "video.mp4")].filter(Boolean) : [];
            return analise?.externo_id ? mensagemManus(cfg.manus!.chave, analise.externo_id, pedido, anexo, extras) : criarTarefaManus(cfg.manus!.chave, cfg.manus!.perfil, rev.titulo, pedido, arquivos, false, extras);
          })();
      } catch (e) {
        s = { ok: false, texto: "", modelo: "", custo: null, erro: erroDe(e, p) };
      }
      await gravarMensagem(linha.get(p)?.id, s, p === "manus");
    }));
  })().catch((e) => console.error("[revisao] conversa", e));

  return { iniciadas, semChave };
}

async function mensagemManus(chave: string, taskId: string, pedido: string, anexo: Arquivo[], extras: any[] = []): Promise<Saida> {
  try {
    const res = await comTempo(`${MANUS}/task.sendMessage`, {
      method: "POST",
      headers: { "x-manus-api-key": chave, "Content-Type": "application/json" },
      body: JSON.stringify({ task_id: taskId, message: { content: [{ type: "text", text: textoParaManus(pedido) }, ...anexo.map(parteManus), ...extras] } }),
    }, 60_000);
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || json?.ok === false) return { ok: false, texto: "", modelo: "manus", custo: null, erro: `Manus: ${json?.error?.message || `erro ${res.status}`}` };
    return { ok: true, texto: "", modelo: "manus", custo: null, externoId: taskId };
  } catch (e) {
    return { ok: false, texto: "", modelo: "manus", custo: null, erro: erroDe(e, "o Manus") };
  }
}

async function gravarMensagem(id: string | undefined, s: Saida, manus = false) {
  if (!id) return;
  const esperandoManus = manus && s.ok;
  const texto = s.ok && !esperandoManus ? textoDaConversa(s.texto) : "";
  await db.from("revisao_materiais_mensagens").update({
    modelo: s.modelo || null,
    custo_usd: s.custo,
    externo_id: s.externoId ?? null,
    status: esperandoManus ? "rodando" : texto ? "concluido" : "erro",
    texto: texto ? texto.slice(0, 20000) : null,
    erro: esperandoManus || texto ? null : s.erro ?? "a IA não respondeu",
    concluido_em: esperandoManus ? null : new Date().toISOString(),
  }).eq("id", id);
}

/** Confere no Manus as respostas da conversa que ainda estão chegando. */
export async function atualizarConversaManus(revisaoId: string): Promise<void> {
  await conferirRespostasManus({ coluna: "revisao_id", valor: revisaoId });
}

async function conferirRespostasManus(dono: { coluna: "revisao_id" | "conversa_id"; valor: string }): Promise<void> {
  const cfg = await configRevisao();
  if (!cfg.manus) return;
  const { data: linhas } = await db.from("revisao_materiais_mensagens").select("id, externo_id, created_at")
    .eq(dono.coluna, dono.valor).eq("autor", "manus").eq("status", "rodando").not("externo_id", "is", null);
  for (const l of (linhas ?? []) as { id: string; externo_id: string; created_at: string }[]) {
    try {
      const id = encodeURIComponent(l.externo_id);
      const [det, msgs] = await Promise.all([manusGet(cfg.manus.chave, `task.detail?task_id=${id}`), manusGet(cfg.manus.chave, `task.listMessages?task_id=${id}&order=desc&limit=50`)]);
      const r = respostaManusDesde(msgs?.messages ?? [], Date.parse(l.created_at), det?.task?.status);
      if (r.situacao === "rodando") continue;
      const creditos = Number.isFinite(Number(det?.task?.credit_usage)) ? Number(det.task.credit_usage) : null;
      usoManus(cfg.manus.perfil, creditos, { [dono.coluna]: dono.valor, etapa: dono.coluna === "conversa_id" ? "sala" : "conversa" });
      await db.from("revisao_materiais_mensagens").update({
        status: r.situacao, texto: r.texto ? textoDaConversa(r.texto).slice(0, 20000) : null, erro: r.erro, concluido_em: new Date().toISOString(),
      }).eq("id", l.id);
    } catch (e) {
      console.error("[revisao] conversa manus", erroDe(e, "o Manus"));
    }
  }
}

// ------------------------------------------------------------------ salas (conversas paralelas)

/**
 * Responde a uma mensagem numa conversa de sala: cada IA recebe a descrição da sala, a memória (pendências) da sala,
 * as revisões feitas nela, a conversa até aqui e o anexo desta mensagem. O Manus usa uma tarefa por conversa
 * (guardada em revisao_salas_conversas.manus_task_id) e é conferido por atualizarSalaManus.
 */
export async function responderSala(conversaId: string, mensagemId: string, pedidas: Provedor[], usuario?: { token: string; userId: string }): Promise<{ iniciadas: Provedor[]; semChave: Provedor[] }> {
  const [{ data: conv }, { data: msg }] = await Promise.all([
    db.from("revisao_salas_conversas").select("*, revisao_salas(nome, descricao, geral)").eq("id", conversaId).maybeSingle(),
    db.from("revisao_materiais_mensagens").select("*").eq("id", mensagemId).eq("conversa_id", conversaId).maybeSingle(),
  ]);
  if (!conv || !msg || msg.autor !== "pessoa") throw new Error("Mensagem não encontrada.");
  const sala: SalaContexto = { nome: conv.revisao_salas?.nome ?? "Sala", descricao: conv.revisao_salas?.descricao ?? "", contextoGeral: await contextoGeralDaEmpresa() };
  const cfg = await configRevisao();
  const disponiveis = provedoresDisponiveis(cfg);
  // @manus, @muse…: só as IAs marcadas respondem; @todos: todas.
  const { data: anterioresPessoa } = await db.from("revisao_materiais_mensagens").select("texto").eq("conversa_id", conversaId)
    .eq("autor", "pessoa").lt("created_at", msg.created_at).order("created_at", { ascending: false }).limit(50);
  const marcadas = iasDaVez(msg.texto ?? "", ((anterioresPessoa ?? []) as any[]).map((m) => m.texto).reverse());
  const quem = marcadas ? marcadas.ias : pedidas;
  const iniciadas = quem.filter((p) => disponiveis.includes(p));
  const semChave = quem.filter((p) => !disponiveis.includes(p));
  if (!iniciadas.length) return { iniciadas, semChave };
  const chamadas = marcadas && !marcadas.todos ? iniciadas : undefined;

  // @sala: o especialista da outra sala entra nesta resposta com a descrição e a memória dela.
  const { data: todasSalas } = await db.from("revisao_salas").select("id, nome, descricao, arquivada, geral");
  const salasNormais = ((todasSalas ?? []) as any[]).filter((s) => !s.geral);
  const citadas = salasMencionadas(msg.texto ?? "", salasNormais, conv.sala_id);
  const convidadas: SalaConvidada[] = [];
  for (const c of citadas) {
    const { data: pc } = await db.from("revisao_materiais_pendencias").select("texto, status, categoria, conferido_nome").eq("sala_id", c.id).order("created_at");
    convidadas.push({ nome: c.nome, descricao: c.descricao, pendencias: (pc ?? []) as PendenciaConversa[] });
  }
  if (citadas.length) await db.from("revisao_materiais_mensagens").update({ salas_mencionadas: citadas.map((c) => c.nome) }).eq("id", mensagemId);
  const outrasSalas = salasNormais.filter((s) => !s.arquivada && s.id !== conv.sala_id).map((s) => s.nome as string);

  const [{ data: mensagens }, { data: pendencias }, { data: revisoes }] = await Promise.all([
    db.from("revisao_materiais_mensagens").select("autor, autor_nome, texto, anexo_nome, anexo_transcricao, status, created_at").eq("conversa_id", conversaId).lte("created_at", msg.created_at).order("created_at"),
    db.from("revisao_materiais_pendencias").select("texto, status, categoria, conferido_nome").eq("sala_id", conv.sala_id).order("created_at"),
    db.from("revisao_materiais").select("titulo, created_at, revisao_materiais_respostas(resultado, status)").eq("sala_id", conv.sala_id).order("created_at", { ascending: false }).limit(10),
  ]);
  const { data: criadas } = await db.from("revisao_materiais_mensagens").insert(
    iniciadas.map((autor) => ({ conversa_id: conversaId, autor, status: "rodando", responde_a: mensagemId })),
  ).select("id, autor");
  const linha = new Map<string, { id: string }>(((criadas ?? []) as any[]).map((c) => [c.autor, c]));
  const participantes = [...new Set([...(((mensagens ?? []) as any[]).map((m) => m.autor).filter((a: string) => a !== "pessoa")), ...iniciadas])] as Provedor[];
  const transcricao = transcricaoConversa((mensagens ?? []) as MensagemConversa[]).slice(-MAX_TRANSCRICAO);
  const pend = (pendencias ?? []) as PendenciaConversa[];
  const resumoRevisoes = ((revisoes ?? []) as any[]).map((r) => {
    const lidos = (r.revisao_materiais_respostas ?? []).map((x: any) => (x.resultado ? lerResultado(x.resultado) : null));
    return { titulo: r.titulo, nota: notaMedia(lidos), problemas: lidos.reduce((t: number, x: any) => t + (x?.problemas.length ?? 0), 0) };
  });

  void (async () => {
    const arquivos: Arquivo[] = [];
    try {
      if (msg.anexo_ia_path) arquivos.push(await lerArquivo(msg.anexo_ia_path, msg.anexo_ia_mime || msg.anexo_mime, msg.anexo_nome || "anexo"));
    } catch (e) {
      for (const p of iniciadas) await gravarMensagem(linha.get(p)?.id, { ok: false, texto: "", modelo: "", custo: null, erro: erroDe(e, "o anexo") });
      return;
    }
    const video = ehVideoMime(msg.anexo_mime) && msg.anexo_path ? msg.anexo_path : null;
    const audio = await notaDoAudio(msg).catch((e) => notaAudio({ nome: msg.anexo_nome, transcricao: null, erro: e?.message }));
    // Uma de cada vez, na ordem Claude → ChatGPT → Muse → Manus: cada uma lê o que as anteriores responderam
    // a esta mensagem, para não repetir nem contradizer; a última fecha com a recomendação final.
    const ordem = PROVEDORES.filter((p) => iniciadas.includes(p));
    const rodada: RespostaRodada[] = [];
    for (const [i, p] of ordem.entries()) {
      const ultima = ordem.length > 1 && i === ordem.length - 1;
      const recebeVideo = (p === "muse" && !!cfg.muse?.recebeVideo) || p === "manus";
      const instr = pedidoSala({ provedor: p, sala, conversa: conv.titulo, participantes, pendencias: pend, temAnexoNovo: !!arquivos.length, revisoes: resumoRevisoes, convidadas, outrasSalas, chamadas, rodada: [...rodada], ultima });
      const nota = `${video ? `\n${notaVideo({ duracao: msg.anexo_video_duracao, recebeVideo, doAnexo: true })}` : ""}${audio ? `\n${audio}` : ""}`;
      const pedido = `${instr}${nota}\n\nConversa até agora:\n${transcricao}`;
      let s: Saida;
      try {
        s = p === "claude" ? (usuario
            ? await (await import("@/lib/revisao-consultas.server")).claudeComConsultas({ pedido, arquivos, usuario, recurso: RECURSO_SALA })
            : await chamarClaude(pedido, arquivos, false, RECURSO_SALA))
          : p === "chatgpt" ? await completionsSala({ url: "https://api.openai.com/v1/chat/completions", chave: cfg.openai!.chave, modelo: cfg.openai!.modelo, provedorUso: "openai", quem: "a OpenAI", jsonNativo: false, recurso: RECURSO_SALA }, pedido, arquivos, usuario)
          : p === "muse" ? await completionsSala({ url: cfg.muse!.url, chave: cfg.muse!.chave, modelo: cfg.muse!.modelo, provedorUso: cfg.muse!.fonte === "meta" ? "meta" : "openrouter", quem: cfg.muse!.quem, jsonNativo: false, extras: { "X-Title": "Gestao Online - Salas" }, recurso: RECURSO_SALA, videos: video && cfg.muse!.recebeVideo ? [await linkAssinado(video)].filter(Boolean) as string[] : [] }, pedido, arquivos, usuario)
          : await (async () => {
            const extras = video ? [await videoParaManus(cfg.manus!.chave, video, msg.anexo_nome || "video.mp4")].filter(Boolean) : [];
            // A tarefa do Manus já tem o contexto e as orientações: a mensagem seguinte vai curta (o Manus recusa acima de ~5 mil tokens).
            if (conv.manus_task_id) return mensagemManus(cfg.manus!.chave, conv.manus_task_id, pedidoCurtoManus({ transcricao, convidadas, chamadas, nota, temAnexoNovo: !!arquivos.length, rodada: [...rodada], ultima }), arquivos, extras);
            const r = await criarTarefaManus(cfg.manus!.chave, cfg.manus!.perfil, `${sala.nome} — ${conv.titulo}`, pedido, arquivos, false, extras);
            if (r.ok && r.externoId) await db.from("revisao_salas_conversas").update({ manus_task_id: r.externoId }).eq("id", conversaId);
            return r;
          })();
      } catch (e) {
        s = { ok: false, texto: "", modelo: "", custo: null, erro: erroDe(e, p) };
      }
      await gravarMensagem(linha.get(p)?.id, s, p === "manus");
      if (s.ok && s.texto.trim()) rodada.push({ provedor: p, texto: s.texto });
    }
  })().catch((e) => console.error("[revisao] sala", e));

  return { iniciadas, semChave };
}

/** Confere no Manus as respostas que ainda estão chegando numa conversa de sala. */
export async function atualizarSalaManus(conversaId: string): Promise<void> {
  await conferirRespostasManus({ coluna: "conversa_id", valor: conversaId });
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
    if (qual === "muse" && cfg.muse?.fonte === "meta") return testarMuseMeta(cfg.muse, ler);
    const c = qual === "chatgpt" ? cfg.openai : cfg.muse;
    if (!c) return { ok: false, erro: "sem chave" };
    const url = qual === "chatgpt" ? "https://api.openai.com/v1/models" : "https://openrouter.ai/api/v1/key";
    return ler(await comTempo(url, { headers: { Authorization: `Bearer ${c.chave}` } }, 20_000));
  } catch (e) {
    return { ok: false, erro: erroDe(e, NOME[qual]) };
  }
}

const NOME: Record<Provedor, string> = { claude: "a Anthropic", chatgpt: "a OpenAI", muse: "o Muse", manus: "o Manus" };

/**
 * Chave da Meta: tenta a lista de modelos; se o endereço não existir (404), faz uma pergunta mínima ao modelo
 * (poucos tokens), que também confere se o nome do modelo existe.
 */
async function testarMuseMeta(
  c: NonNullable<ConfigRevisao["muse"]>,
  ler: (res: Response) => Promise<{ ok: boolean; erro: string | null }>,
): Promise<{ ok: boolean; erro: string | null }> {
  const base = c.url.replace(/\/chat\/completions$/, "");
  const lista = await comTempo(`${base}/models`, { headers: { Authorization: `Bearer ${c.chave}` } }, 20_000).catch(() => null);
  if (lista && lista.status !== 404 && lista.status !== 405) return ler(lista);
  const res = await comTempo(c.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.chave}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: c.modelo, messages: [{ role: "user", content: "Responda só: ok" }], max_tokens: 16 }),
  }, 30_000);
  if (res.status === 400 || res.status === 404) {
    const j: any = await res.json().catch(() => ({}));
    const m = j?.error?.message || j?.message || "";
    return { ok: false, erro: `a Meta aceitou a chave, mas recusou o modelo "${c.modelo}"${m ? ` (${m})` : ""}: confira o nome do modelo (ex.: muse-spark-1.3)` };
  }
  return ler(res);
}
