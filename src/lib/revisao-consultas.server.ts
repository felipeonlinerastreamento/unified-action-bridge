// Consultas ao sistema para o Claude das salas da Revisão de materiais.
//
// O Claude da sala pode pedir dados do Gestão (Financeiro, CRM, Atendimentos) no meio da resposta.
// Cada consulta reaproveita as ferramentas do conector do Claude (src/lib/mcp/tools) e roda com o
// login de quem escreveu a mensagem, então vale a mesma permissão da tela: quem não tem acesso ao
// Financeiro recebe "sem acesso", nunca o número. Tudo é só leitura.

import { z } from "zod";
import financeiroDre from "@/lib/mcp/tools/financeiro-dre";
import financeiroTotais from "@/lib/mcp/tools/financeiro-totais";
import financeiroLancamentos from "@/lib/mcp/tools/financeiro-lancamentos";
import financeiroCategorias from "@/lib/mcp/tools/financeiro-categorias";
import listTickets from "@/lib/mcp/tools/list-tickets";
import getTicket from "@/lib/mcp/tools/get-ticket";
import crmLembretes from "@/lib/mcp/tools/crm-lembretes";
import { supabaseForUser } from "@/lib/mcp/supabase";
import { iaComFerramentas } from "@/lib/ia.server";
import { iaBloqueadaPeloLimite, registrarUsoIa } from "@/lib/custos-ia.server";
import { ERRO_LIMITE_IA } from "@/lib/custos-sistema";
import { lerDataUri } from "@/lib/ia-anthropic";
import { custoTokensUsd } from "@/lib/custos-sistema";
import { MAX_RESULTADO_CONSULTA, MAX_RODADAS_CONSULTA, MODELO_CLAUDE_SALA_PADRAO, cortarResultado, oportunidadesResumo, recusouFerramentas, textoFinalClaude } from "@/lib/revisao-consultas";

/** Quem está perguntando: o mesmo formato que as ferramentas do conector esperam (ToolContext). */
export type Usuario = { token: string; userId: string };

function contexto(u: Usuario): any {
  return { isAuthenticated: () => !!u.token, getToken: () => u.token, getUserId: () => u.userId };
}

type Consulta = { nome: string; descricao: string; shape: Record<string, z.ZodTypeAny>; executar: (entrada: any, u: Usuario) => Promise<string> };

/** Liga uma ferramenta do conector como consulta (mesma descrição, mesmos parâmetros, mesma permissão). */
function doConector(t: any): Consulta {
  const def = t?.handler ? t : (t?.definition ?? t);
  return {
    nome: String(def.name),
    descricao: String(def.description ?? def.title ?? def.name),
    shape: def.inputSchema ?? {},
    executar: async (entrada, u) => {
      if (typeof def.handler !== "function") return "Esta consulta não está disponível agora.";
      const r: any = await def.handler(entrada, contexto(u));
      const texto = (r?.content ?? []).map((c: any) => (c?.type === "text" ? c.text : "")).join("\n").trim();
      return r?.isError ? `Erro: ${texto || "a consulta falhou"}` : texto || "(sem resultado)";
    },
  };
}

/** Oportunidades do funil (o conector só tinha lembretes). Mesma regra de acesso da aba Oportunidades. */
const crmOportunidades: Consulta = {
  nome: "crm_oportunidades",
  descricao:
    "Oportunidades do CRM (funil): totais por etapa e situação, valor esperado, e a lista das oportunidades filtradas " +
    "(título, empresa, etapa, valor, responsável, criação, previsão de fechamento). Só o que o usuário pode ver na tela. Só leitura.",
  shape: {
    status: z.enum(["aberta", "ganha", "perdida", "todas"]).optional().describe("Padrão: aberta (nem ganha nem perdida)."),
    criadas_de: z.string().optional().describe("Criadas a partir de (AAAA-MM-DD)."),
    criadas_ate: z.string().optional().describe("Criadas até (AAAA-MM-DD)."),
    busca: z.string().max(100).optional().describe("Texto no título, empresa ou contato."),
    limite: z.number().int().min(1).max(200).optional().describe("Máximo de oportunidades listadas (padrão 50)."),
  },
  executar: async (e, u) => {
    const sb: any = supabaseForUser(contexto(u));
    const { data: pode, error: errPode } = await sb.rpc("crm_tab_allowed", { _tab: "pipeline" });
    if (errPode) return `Erro: não consegui conferir a permissão (${errPode.message}).`;
    if (pode !== true) return "Erro: sem acesso ao CRM › Oportunidades no Gestão Online.";
    const { data: etapas } = await sb.from("crm_pipeline_stages").select("id, name, position, is_won, is_lost");
    let q = sb.from("crm_opportunities")
      .select("id, title, company_name, contact_name, stage_id, expected_value, status, owner_id, created_by, created_at, expected_close_date, closed_at, source")
      .eq("is_teste", false).order("created_at", { ascending: false }).limit(2000);
    if (e.criadas_de) q = q.gte("created_at", e.criadas_de);
    if (e.criadas_ate) q = q.lte("created_at", `${e.criadas_ate}T23:59:59`);
    if (e.busca) q = q.or(`title.ilike.%${e.busca}%,company_name.ilike.%${e.busca}%,contact_name.ilike.%${e.busca}%`);
    const { data, error } = await q;
    if (error) return `Erro: ${error.message}`;
    const donos = [...new Set(((data ?? []) as any[]).map((o) => o.owner_id ?? o.created_by).filter(Boolean))];
    const { data: pessoas } = donos.length ? await sb.from("profiles").select("user_id, name").in("user_id", donos) : { data: [] };
    return JSON.stringify(oportunidadesResumo((data ?? []) as any[], (etapas ?? []) as any[], (pessoas ?? []) as any[], { status: e.status ?? "aberta", limite: e.limite ?? 50 }), null, 1);
  },
};

export const CONSULTAS: Consulta[] = [
  doConector(financeiroDre), doConector(financeiroTotais), doConector(financeiroLancamentos), doConector(financeiroCategorias),
  crmOportunidades, doConector(crmLembretes),
  doConector(listTickets), doConector(getTicket),
];

function esquema(shape: Record<string, z.ZodTypeAny>): any {
  try {
    const s: any = z.toJSONSchema(z.object(shape));
    delete s.$schema;
    return s;
  } catch {
    return { type: "object", properties: {} };
  }
}

const FERRAMENTAS = () => CONSULTAS.map((c) => ({ name: c.nome, description: c.descricao.slice(0, 1000), input_schema: esquema(c.shape) }));

async function rodarConsulta(nome: string, entrada: unknown, u: Usuario): Promise<string> {
  const c = CONSULTAS.find((x) => x.nome === nome);
  if (!c) return `Erro: consulta ${nome} não existe.`;
  const lido = z.object(c.shape).safeParse(entrada ?? {});
  if (!lido.success) return `Erro: parâmetros inválidos (${lido.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}).`;
  try {
    return cortarResultado(await c.executar(lido.data, u), MAX_RESULTADO_CONSULTA);
  } catch (e: any) {
    return `Erro: ${e?.message ?? e}`;
  }
}

const SISTEMA = `Você é o Claude dentro do Gestão Online (Online Rastreamento), respondendo numa sala da Revisão de materiais.
Você pode consultar dados reais do sistema com as ferramentas (Financeiro, CRM, Atendimentos). Elas rodam com as permissões de quem perguntou e são só leitura.
- Quando a pergunta depender de número ou dado do sistema, consulte antes de responder. Não invente número: se a consulta falhar ou o usuário não tiver acesso, diga isso.
- Diga de onde veio cada número (ex.: "DRE de jan a dez/2026, competência") e o período.
- Não exponha dados de um cliente para quem não pediu e não liste CPF/CNPJ ou valores de clientes sem necessidade.
- Seja econômico: uma ou poucas consultas bem filtradas.`;

/**
 * Claude com consultas ao sistema: até MAX_RODADAS_CONSULTA idas e voltas (pede dado → recebe → responde).
 * Usa o modelo das salas (Opus, ou REVISAO_MODELO_CLAUDE_SALA) e soma o custo de todas as rodadas.
 */
export async function claudeComConsultas(p: { pedido: string; arquivos: { dataUri: string; mime: string }[]; usuario: Usuario; recurso: string }): Promise<{ ok: boolean; texto: string; modelo: string; custo: number | null; erro?: string }> {
  const modelo = (process.env.REVISAO_MODELO_CLAUDE_SALA || "").trim() || MODELO_CLAUDE_SALA_PADRAO;
  const partes: any[] = [{ type: "text", text: p.pedido }];
  for (const a of p.arquivos) {
    const d = lerDataUri(a.dataUri);
    if (!d) continue;
    partes.push(d.mime === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: d.mime, data: d.dados } }
      : { type: "image", source: { type: "base64", media_type: d.mime, data: d.dados } });
  }
  const mensagens: any[] = [{ role: "user", content: partes }];
  let custo = 0;
  for (let rodada = 0; rodada < MAX_RODADAS_CONSULTA; rodada++) {
    const ultima = rodada === MAX_RODADAS_CONSULTA - 1;
    const r = await iaComFerramentas({
      nivel: "forte", modelo, system: SISTEMA, messages: mensagens, tools: FERRAMENTAS(), maxTokens: 6000, recurso: p.recurso,
      ...(ultima ? { toolChoice: { type: "none" } } : {}),
    });
    if (!r.ok) return { ok: false, texto: "", modelo, custo: custo || null, erro: r.erro };
    custo += custoTokensUsd(modelo, Number(r.json?.usage?.input_tokens ?? 0), Number(r.json?.usage?.output_tokens ?? 0)) ?? 0;
    const blocos: any[] = r.json?.content ?? [];
    const pedidos = blocos.filter((b) => b?.type === "tool_use");
    if (!pedidos.length || r.json?.stop_reason !== "tool_use") {
      const texto = textoFinalClaude(blocos);
      return texto ? { ok: true, texto, modelo, custo: custo || null } : { ok: false, texto: "", modelo, custo: custo || null, erro: "o Claude não respondeu" };
    }
    mensagens.push({ role: "assistant", content: blocos });
    const resultados = [];
    for (const b of pedidos) resultados.push({ type: "tool_result", tool_use_id: b.id, content: await rodarConsulta(b.name, b.input, p.usuario) });
    mensagens.push({ role: "user", content: resultados });
  }
  return { ok: false, texto: "", modelo, custo: custo || null, erro: "o Claude não terminou a resposta" };
}


// ------------------------------------------------------------------ ChatGPT e Muse (formato chat completions)

const FERRAMENTAS_COMPLETIONS = () => CONSULTAS.map((c) => ({ type: "function", function: { name: c.nome, description: c.descricao.slice(0, 1000), parameters: esquema(c.shape) } }));

/**
 * ChatGPT (OpenAI) e Muse (Meta ou OpenRouter) com as mesmas consultas, no formato "tools" do chat completions.
 * Quando o serviço recusa ferramentas (modelo sem suporte), devolve semFerramentas para quem chamou seguir sem consultas.
 */
export async function completionsComConsultas(p: {
  url: string; chave: string; modelo: string; provedorUso: string; quem: string; extras?: Record<string, string>;
  recurso: string; partes: any[]; usuario: Usuario;
}): Promise<{ ok: boolean; texto: string; modelo: string; custo: number | null; erro?: string; semFerramentas?: boolean }> {
  if (await iaBloqueadaPeloLimite()) return { ok: false, texto: "", modelo: p.modelo, custo: null, erro: ERRO_LIMITE_IA };
  const mensagens: any[] = [{ role: "system", content: SISTEMA.replace("Você é o Claude", "Você é uma IA") }, { role: "user", content: p.partes }];
  let custo = 0;
  let modeloVisto = p.modelo;
  for (let rodada = 0; rodada < MAX_RODADAS_CONSULTA; rodada++) {
    const ultima = rodada === MAX_RODADAS_CONSULTA - 1;
    const corpo: Record<string, unknown> = { model: p.modelo, messages: mensagens, tools: FERRAMENTAS_COMPLETIONS(), tool_choice: ultima ? "none" : "auto" };
    if (p.provedorUso === "openai") corpo.max_completion_tokens = 16000;
    else corpo.max_tokens = 8000;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 240_000);
    let res: Response;
    let json: any;
    try {
      res = await fetch(p.url, { method: "POST", headers: { Authorization: `Bearer ${p.chave}`, "Content-Type": "application/json", ...(p.extras ?? {}) }, body: JSON.stringify(corpo), signal: ctl.signal });
      json = await res.json().catch(() => ({}));
    } catch (e: any) {
      return { ok: false, texto: "", modelo: modeloVisto, custo: custo || null, erro: e?.name === "AbortError" ? `${p.quem} demorou demais` : `${p.quem}: ${e?.message ?? e}` };
    } finally {
      clearTimeout(t);
    }
    const entrada = Number(json?.usage?.prompt_tokens ?? 0);
    const saida = Number(json?.usage?.completion_tokens ?? 0);
    modeloVisto = String(json?.model || p.modelo);
    if (entrada || saida) void registrarUsoIa({ recurso: p.recurso, modelo: p.modelo, provedor: p.provedorUso, entrada, saida });
    custo += typeof json?.usage?.cost === "number" ? json.usage.cost : (custoTokensUsd(p.modelo, entrada, saida) ?? 0);
    if (!res.ok) {
      const m = String(json?.error?.message || `erro ${res.status}`);
      if (rodada === 0 && recusouFerramentas(res.status, m)) return { ok: false, texto: "", modelo: modeloVisto, custo: custo || null, semFerramentas: true };
      return { ok: false, texto: "", modelo: modeloVisto, custo: custo || null, erro: res.status === 401 ? `${p.quem} recusou a chave (${m})` : res.status === 402 || res.status === 429 ? `${p.quem} sem crédito ou no limite agora (${m})` : `${p.quem}: ${m}` };
    }
    const msg = json?.choices?.[0]?.message ?? {};
    const chamadas: any[] = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (!chamadas.length) {
      const texto = String(msg.content ?? "").trim();
      return texto ? { ok: true, texto, modelo: modeloVisto, custo: custo || null } : { ok: false, texto: "", modelo: modeloVisto, custo: custo || null, erro: `${p.quem} não respondeu` };
    }
    mensagens.push({ role: "assistant", content: msg.content ?? null, tool_calls: chamadas });
    for (const c of chamadas) {
      let entradaFn: unknown = {};
      try { entradaFn = JSON.parse(String(c?.function?.arguments || "{}")); } catch { entradaFn = {}; }
      mensagens.push({ role: "tool", tool_call_id: c.id, content: await rodarConsulta(String(c?.function?.name ?? ""), entradaFn, p.usuario) });
    }
  }
  return { ok: false, texto: "", modelo: modeloVisto, custo: custo || null, erro: `${p.quem} não terminou a resposta` };
}
