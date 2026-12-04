/**
 * Robô de atendimento em modo conversa (agente). Server-only.
 *
 * Fluxo: o webhook chama `agendarAgente` a cada mensagem do cliente; depois de alguns segundos
 * (para juntar mensagens seguidas) `processarAgente` lê a conversa, consulta os dados do cliente
 * com ferramentas e faz UMA coisa: responde (assinado como o responsável pela conversa) ou chama
 * o operador por pop-up, sem avisar o cliente, e pausa nesta conversa até alguém devolver.
 * O scanner de um minuto (`processarAgentesPendentes`) é a rede de segurança se o servidor reiniciar.
 * Regras puras em robo-agente.ts.
 */

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assinarComoResponsavel } from "@/lib/bot-aprendizado";
import { assignIfNeeded, operatorNameFor } from "@/lib/bot-auto-reply.server";
import { iaComFerramentas, iaFerramentasDisponivel } from "@/lib/ia.server";
import {
  FERRAMENTAS_AGENTE,
  FERRAMENTAS_FINAIS,
  clienteEsperandoResposta,
  esperaAgente,
  historicoParaIa,
  instrucoesComEnsinos,
  lerDecisao,
  precisaEscalar,
  mesmoTelefone,
  promptAgente,
  respostaPermitida,
  situacaoAgente,
  variacoesTelefone,
  type ClienteIdentificado,
  type DecisaoAgente,
  type EstadoAgente,
  type MensagemConversa,
} from "@/lib/robo-agente";
import { loadZapiChannel, zapiSendText } from "@/lib/zapi.server";

const db = supabaseAdmin as any;
const RODADAS_MAX = 6;
const emAndamento = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export type ConfigAgente = {
  modo_agente?: boolean;
  agente_instrucoes?: string | null;
  agente_espera_segundos?: number | null;
  agente_max_respostas?: number | null;
  agente_escalar_minutos?: number | null;
  padrao_escrita?: string | null;
  observe_only?: boolean;
  is_enabled?: boolean;
  permite_teste_manual?: boolean;
};

export function agenteDisponivel(cfg: ConfigAgente | null | undefined): boolean {
  return !!cfg?.modo_agente && iaFerramentasDisponivel();
}

async function lerConfig(): Promise<ConfigAgente | null> {
  const { data } = await db.from("bot_auto_reply_settings").select("*").order("created_at", { ascending: true }).limit(1).maybeSingle();
  return data ?? null;
}

async function lerEstado(chatId: string): Promise<{ bot: Record<string, any>; agente: EstadoAgente; chat: any }> {
  const { data: chat } = await db.from("zapi_chats")
    .select("id, channel_id, phone, contact_name, assigned_to, sector_name, bot_state, robo_ativo, robo_ativo_em")
    .eq("id", chatId).maybeSingle();
  const bot = (chat?.bot_state ?? {}) as Record<string, any>;
  return { bot, agente: (bot.agente ?? {}) as EstadoAgente, chat };
}

async function gravarEstado(chatId: string, agente: EstadoAgente): Promise<void> {
  const { bot } = await lerEstado(chatId);
  await db.from("zapi_chats").update({ bot_state: { ...bot, agente } }).eq("id", chatId);
}

/** Agenda a próxima rodada do robô nesta conversa (cada mensagem nova do cliente empurra a espera). */
export async function agendarAgente(chatId: string, cfg: ConfigAgente, esperaMs?: number): Promise<void> {
  const espera = esperaMs ?? esperaAgente(cfg.agente_espera_segundos);
  const { agente } = await lerEstado(chatId);
  await gravarEstado(chatId, { ...agente, pendente_ate: Date.now() + espera });
  const antigo = timers.get(chatId);
  if (antigo) clearTimeout(antigo);
  timers.set(chatId, setTimeout(() => {
    timers.delete(chatId);
    processarAgente(chatId).catch((e) => console.error("[robo-agente] rodada falhou", chatId, e));
  }, espera + 200));
}

/** Rede de segurança do scanner: rodadas vencidas que ninguém processou (ex.: servidor reiniciou). */
export async function processarAgentesPendentes(): Promise<number> {
  await escalarChamadasSemResposta().catch((e) => console.error("[robo-agente] escalonamento", e));
  const { data } = await db.from("zapi_chats").select("id, bot_state").not("bot_state->agente->pendente_ate", "is", null).limit(100);
  let n = 0;
  for (const c of (data ?? []) as any[]) {
    const ate = Number(c.bot_state?.agente?.pendente_ate ?? 0);
    if (!ate || Date.now() < ate + 5000 || timers.has(c.id)) continue;
    await processarAgente(c.id).catch((e) => console.error("[robo-agente] scanner", c.id, e));
    n++;
  }
  return n;
}

/** Chamadas do robô em que ninguém entrou depois de X minutos: avisa o resto do setor. */
async function escalarChamadasSemResposta(): Promise<void> {
  const cfg = await lerConfig();
  if (!cfg?.modo_agente) return;
  const minutos = Number(cfg.agente_escalar_minutos ?? 5) || 5;
  const { data } = await db.from("zapi_chats")
    .select("id, channel_id, phone, contact_name, sector_name, bot_state")
    .eq("bot_state->agente->>pausado", "true").eq("bot_state->agente->>chamou_operador", "true").limit(100);
  for (const c of (data ?? []) as any[]) {
    const estado = (c.bot_state?.agente ?? {}) as EstadoAgente;
    if (estado.escalado_em) continue;
    if (precisaEscalar(estado, await mensagensDaConversa(c.id), minutos)) await escalar(c, estado, minutos);
  }
}

async function mensagensDaConversa(chatId: string): Promise<MensagemConversa[]> {
  const { data } = await db.from("zapi_messages")
    .select("from_me, is_bot_message, is_whisper, sent_by_user_id, text, transcricao, media_type, created_at")
    .eq("chat_id", chatId).order("created_at", { ascending: false }).limit(40);
  return ((data ?? []) as MensagemConversa[]).reverse();
}

/** Empresa do telefone: company_phones primeiro, depois os contatos da empresa. */
async function identificarCliente(telefone: string): Promise<ClienteIdentificado> {
  const variacoes = variacoesTelefone(telefone);
  if (!variacoes.length) return null;
  const { data: fones } = await db.from("company_phones").select("company_id, contact_name, phone_number").in("phone_number", variacoes).limit(5);
  let empresaId: string | null = fones?.[0]?.company_id ?? null;
  let contato: string | null = fones?.[0]?.contact_name ?? null;
  if (!empresaId) {
    const final = variacoes[0].slice(-8);
    const { data: ids } = await db.rpc("robo_empresas_do_telefone", { _final: final });
    const lista = ((ids ?? []) as any[]).map((r) => r.id ?? r).filter(Boolean);
    const { data: candidatas } = lista.length ? await db.from("companies").select("id, contacts, phone").in("id", lista) : { data: [] };
    for (const c of (candidatas ?? []) as any[]) {
      const lista = Array.isArray(c.contacts) ? c.contacts : [];
      const achado = lista.find((x: any) => x?.phone && mesmoTelefone(String(x.phone), telefone));
      if (achado || (c.phone && mesmoTelefone(String(c.phone), telefone))) {
        empresaId = c.id;
        contato = achado?.name ?? null;
        break;
      }
    }
  }
  if (!empresaId) return null;
  const { data: emp } = await db.from("companies").select("id, name, cnpj").eq("id", empresaId).maybeSingle();
  if (!emp) return null;
  return { empresaId: emp.id, nome: emp.name, cnpj: emp.cnpj ? String(emp.cnpj).replace(/\D/g, "") || null : null, contato };
}

async function exemplosAprovados(): Promise<{ assunto: string; resposta: string }[]> {
  const { data } = await db.from("bot_auto_reply_rules").select("name, reply_text, is_enabled").eq("is_enabled", true).order("priority").limit(40);
  return ((data ?? []) as any[])
    .filter((r) => String(r.reply_text ?? "").trim())
    .map((r) => ({ assunto: r.name, resposta: String(r.reply_text).split(/\n-{3,}\n/)[0].trim() }));
}

async function ensinosAprovados(): Promise<{ situacao: string | null; texto: string }[]> {
  const { data } = await db.from("bot_agente_ensinos").select("situacao, texto").eq("status", "aprovado").order("criado_em", { ascending: false }).limit(60);
  return (data ?? []) as any[];
}

/** Executa uma ferramenta de consulta. Tudo só leitura e só do cliente identificado. */
async function executarFerramenta(nome: string, entrada: any, cliente: ClienteIdentificado): Promise<unknown> {
  if (!cliente) return { erro: "Cliente não identificado pelo telefone. Pergunte a empresa ou o CNPJ; sem isso não informe dados." };
  if (nome === "dados_do_cliente") {
    const { data: emp } = await db.from("companies").select("name, cnpj, contacts, plan_tier").eq("id", cliente.empresaId).maybeSingle();
    const { data: rc } = await db.from("rc_clients").select("vehicle_count").eq("company_id", cliente.empresaId).limit(5);
    return {
      empresa: emp?.name, cnpj: emp?.cnpj, plano: emp?.plan_tier ?? null,
      contatos: (Array.isArray(emp?.contacts) ? emp.contacts : []).map((c: any) => c?.name).filter(Boolean).slice(0, 10),
      placas: (rc ?? []).reduce((s: number, r: any) => s + Number(r.vehicle_count ?? 0), 0) || null,
    };
  }
  if (nome === "placas_sem_comunicacao") {
    const { data: rcs } = await db.from("rc_clients").select("id").eq("company_id", cliente.empresaId);
    const ids = (rcs ?? []).map((r: any) => r.id);
    if (!ids.length) return { placas: [], aviso: "Cliente sem placas no levantamento de comunicação." };
    const { data: ult } = await db.from("rc_vehicles").select("import_date").in("client_id", ids).order("import_date", { ascending: false }).limit(1);
    const dia = ult?.[0]?.import_date;
    let q = db.from("rc_vehicles").select("plate, days_offline, last_communication, status, observation").in("client_id", ids);
    if (dia) q = q.eq("import_date", dia);
    const placa = String(entrada?.placa ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const { data } = await q.order("days_offline", { ascending: false }).limit(50);
    const lista = ((data ?? []) as any[]).filter((v) => !placa || String(v.plate ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").includes(placa));
    return { levantamento: dia ?? null, placas: lista.map((v) => ({ placa: v.plate, dias_sem_comunicar: v.days_offline, ultima_comunicacao: v.last_communication, situacao: v.status })) };
  }
  if (nome === "faturas_em_aberto") {
    if (!cliente.cnpj) return { erro: "Empresa sem CNPJ cadastrado." };
    const { data } = await db.from("fin_lancamentos")
      .select("vencimento, valor, linha_digitavel, numero_documento, status")
      .eq("tipo", "receber").eq("documento_contraparte", cliente.cnpj).neq("status", "pago").neq("status", "cancelado")
      .order("vencimento", { ascending: true }).limit(12);
    return { faturas: (data ?? []).map((f: any) => ({ vencimento: f.vencimento, valor: f.valor, linha_digitavel: f.linha_digitavel, documento: f.numero_documento })) };
  }
  if (nome === "chamados_abertos") {
    const { data } = await db.from("service_tickets")
      .select("protocol_number, category, subcategory_name, status, tech_stage, plate, created_at")
      .eq("company_id", cliente.empresaId).in("status", ["aberto", "em_andamento", "reaberto"])
      .order("created_at", { ascending: false }).limit(10);
    return { chamados: data ?? [] };
  }
  return { erro: `Ferramenta desconhecida: ${nome}` };
}

/** Conversa com a IA até ela escolher a ação final (responder ou chamar o operador). */
async function decidir(cfg: ConfigAgente, chat: any, mensagens: MensagemConversa[], cliente: ClienteIdentificado): Promise<DecisaoAgente> {
  const system = promptAgente({
    padraoEscrita: cfg.padrao_escrita,
    instrucoes: instrucoesComEnsinos(cfg.agente_instrucoes, await ensinosAprovados()),
    cliente,
    nomeContato: chat.contact_name,
    exemplos: await exemplosAprovados(),
    agora: new Date(),
  });
  const conversa: any[] = historicoParaIa(mensagens).map((m) => ({ role: m.role, content: m.content }));
  if (!conversa.length) return lerDecisao(null, null);
  for (let rodada = 0; rodada < RODADAS_MAX; rodada++) {
    const ultima = rodada === RODADAS_MAX - 1;
    const r = await iaComFerramentas({
      nivel: "forte",
      system,
      messages: conversa,
      tools: ultima ? FERRAMENTAS_AGENTE.filter((f) => FERRAMENTAS_FINAIS.has(f.name)) : [...FERRAMENTAS_AGENTE],
      toolChoice: { type: "any" },
    });
    if (!r.ok) {
      console.error("[robo-agente] IA", r.erro);
      return { acao: "chamar_operador", motivo: "Falha ao consultar a IA", resumo: r.erro ?? "", setor: null, mensagemAoCliente: "" };
    }
    const blocos: any[] = Array.isArray(r.json?.content) ? r.json.content : [];
    const usos = blocos.filter((b) => b?.type === "tool_use");
    const final = usos.find((u) => FERRAMENTAS_FINAIS.has(u.name));
    if (final) return lerDecisao(final.name, final.input);
    if (!usos.length) return lerDecisao(null, null);
    conversa.push({ role: "assistant", content: blocos });
    const resultados = [];
    for (const u of usos) {
      let saida: unknown;
      try { saida = await executarFerramenta(u.name, u.input, cliente); }
      catch (e) { saida = { erro: e instanceof Error ? e.message : String(e) }; }
      resultados.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(saida).slice(0, 8000) });
    }
    conversa.push({ role: "user", content: resultados });
  }
  return lerDecisao(null, null);
}

async function enviarAoCliente(chat: any, texto: string): Promise<void> {
  const operador = await operatorNameFor(chat.id);
  const final = assinarComoResponsavel(texto, operador);
  const creds = await loadZapiChannel(supabaseAdmin, chat.channel_id);
  const r: any = await zapiSendText(creds, chat.phone, final);
  await db.from("zapi_messages").insert({
    chat_id: chat.id,
    zapi_message_id: r?.messageId || r?.id || r?.zaapId || null,
    from_me: true,
    is_bot_message: true,
    text: final,
    status: "sent",
  });
}

/** Pop-up para quem vai assumir: o responsável da conversa; sem responsável, quem o setor indicar; senão a gestão. */
async function chamarOperador(chat: any, d: Extract<DecisaoAgente, { acao: "chamar_operador" }>, cliente: ClienteIdentificado): Promise<string[]> {
  if (d.setor && !chat.assigned_to) await assignIfNeeded(chat.id, d.setor);
  const { data: atual } = await db.from("zapi_chats").select("assigned_to").eq("id", chat.id).maybeSingle();
  let destinos: string[] = atual?.assigned_to ? [atual.assigned_to] : [];
  if (!destinos.length) {
    const { data: gestao } = await db.from("user_roles").select("user_id").in("role", ["admin", "gestor"]);
    destinos = [...new Set(((gestao ?? []) as any[]).map((g) => g.user_id))];
  }
  const quem = cliente?.nome || chat.contact_name || chat.phone;
  const mensagem = [`Motivo: ${d.motivo}`, d.resumo ? `\n${d.resumo}` : "", "\nO cliente não foi avisado. Ao entrar na conversa, você decide se devolve ao robô ou segue no atendimento."].join("");
  if (destinos.length) {
    await db.from("notifications").insert(destinos.map((user_id) => ({
      user_id,
      type: "robo_chama_operador",
      title: `Robô chamou você: ${quem}`,
      message: mensagem,
      show_as_popup: true,
      metadata: { chat_id: chat.id, channel_id: chat.channel_id },
    })));
  }
  return destinos;
}

/** Pessoas ativas do setor da conversa (para escalar quando ninguém entrou). */
async function pessoasDoSetor(setor: string | null): Promise<string[]> {
  if (!setor) return [];
  const { data: sec } = await db.from("sectors").select("id").eq("name", setor).limit(1).maybeSingle();
  if (!sec) return [];
  const { data: us } = await db.from("user_sector_assignments").select("user_id").eq("sector_id", sec.id);
  const ids = [...new Set(((us ?? []) as any[]).map((u) => u.user_id))];
  if (!ids.length) return [];
  const { data: ativos } = await db.from("profiles").select("user_id, is_active").in("user_id", ids);
  return ((ativos ?? []) as any[]).filter((p) => p.is_active !== false).map((p) => p.user_id);
}

/** Pop-up de novo, para o resto do setor (ou a gestão), quando ninguém entrou a tempo. */
async function escalar(chat: any, estado: EstadoAgente, minutos: number): Promise<void> {
  const ja = new Set(estado.notificados ?? []);
  let destinos = (await pessoasDoSetor(chat.sector_name)).filter((u) => !ja.has(u));
  if (!destinos.length) {
    const { data: gestao } = await db.from("user_roles").select("user_id").in("role", ["admin", "gestor"]);
    destinos = [...new Set(((gestao ?? []) as any[]).map((g) => g.user_id))].filter((u) => !ja.has(u));
  }
  if (destinos.length) {
    await db.from("notifications").insert(destinos.map((user_id) => ({
      user_id,
      type: "robo_chama_operador",
      title: `Cliente esperando há ${minutos} min: ${chat.contact_name || chat.phone}`,
      message: `Ninguém entrou na conversa depois que o robô chamou.\nMotivo: ${estado.motivo ?? "-"}${estado.resumo ? `\n\n${estado.resumo}` : ""}`,
      show_as_popup: true,
      metadata: { chat_id: chat.id, channel_id: chat.channel_id },
    })));
  }
  await gravarEstado(chat.id, { ...estado, escalado_em: new Date().toISOString(), notificados: [...ja, ...destinos] });
}

async function registrar(chat: any, ultimaDoCliente: string, outcome: string, extra: Record<string, unknown> = {}) {
  await db.from("bot_auto_reply_log").insert({
    chat_id: chat.id,
    channel_id: chat.channel_id,
    rule_id: null,
    rule_name: "Robô (conversa)",
    incoming_text: ultimaDoCliente,
    detected_intent: (extra.detected_intent as string) ?? "Robô (conversa)",
    reply_text: (extra.reply_text as string) ?? null,
    collected_data: extra.collected_data ?? {},
    outcome,
  });
}

/** Uma rodada do robô na conversa. */
export async function processarAgente(chatId: string): Promise<void> {
  if (emAndamento.has(chatId)) return;
  emAndamento.add(chatId);
  try {
    const cfg = await lerConfig();
    const { agente, chat } = await lerEstado(chatId);
    if (!chat || !agente.pendente_ate) return;
    if (Date.now() + 500 < Number(agente.pendente_ate)) return; // chegou mensagem nova: a rodada seguinte responde
    const limpo: EstadoAgente = { ...agente, pendente_ate: null };
    await gravarEstado(chatId, limpo);
    if (!cfg || !agenteDisponivel(cfg)) return;

    const geral = !!cfg.is_enabled && !cfg.observe_only;
    const manual = !!cfg.permite_teste_manual && chat.robo_ativo === true;
    const escuta = !geral && !manual && !!cfg.observe_only;
    if (!geral && !manual && !escuta) return;

    const mensagens = await mensagensDaConversa(chatId);
    if (!clienteEsperandoResposta(mensagens)) return; // alguém já respondeu
    // Na escuta os operadores atendem normalmente: o robô só simula, então não pausa.
    const situacao = escuta ? { pausado: false, motivo: null } : situacaoAgente(limpo, mensagens, chat.robo_ativo_em);
    if (situacao.pausado) {
      if (!limpo.pausado) await gravarEstado(chatId, { ...limpo, pausado: true, chamou_operador: false, motivo: situacao.motivo, pausado_em: new Date().toISOString() });
      return;
    }
    const ultimaDoCliente = [...mensagens].reverse().find((m) => !m.from_me);
    const textoCliente = String(ultimaDoCliente?.transcricao || ultimaDoCliente?.text || "");

    const max = Number(cfg.agente_max_respostas ?? 20) || 20;
    const cliente = await identificarCliente(chat.phone);
    let decisao = await decidir(cfg, chat, mensagens, cliente);
    if ((limpo.respostas ?? 0) >= max && decisao.acao === "responder") {
      decisao = { acao: "chamar_operador", motivo: `Conversa longa (${max} respostas do robô)`, resumo: "", setor: null, mensagemAoCliente: "" };
    }
    if (decisao.acao === "responder" && !respostaPermitida(decisao.texto)) {
      decisao = { acao: "chamar_operador", motivo: "O robô não soube responder", resumo: "", setor: null, mensagemAoCliente: "" };
    }

    if (escuta) {
      await registrar(chat, textoCliente, "simulated", {
        detected_intent: decisao.acao === "responder" ? "Robô (conversa)" : `Chamaria o operador: ${decisao.motivo}`,
        reply_text: decisao.acao === "responder" ? decisao.texto : decisao.resumo || null,
      });
      return;
    }

    if (decisao.acao === "responder") {
      await enviarAoCliente(chat, decisao.texto);
      await gravarEstado(chatId, { ...limpo, respostas: (limpo.respostas ?? 0) + 1 });
      await registrar(chat, textoCliente, "sent", { reply_text: decisao.texto });
      return;
    }

    if (decisao.mensagemAoCliente && respostaPermitida(decisao.mensagemAoCliente)) {
      await enviarAoCliente(chat, decisao.mensagemAoCliente);
    }
    const pausadoEm = new Date().toISOString();
    await gravarEstado(chatId, { ...limpo, pausado: true, chamou_operador: true, motivo: decisao.motivo, resumo: decisao.resumo || null, pausado_em: pausadoEm, escalado_em: null });
    const notificados = await chamarOperador(chat, decisao, cliente);
    const { agente: depois } = await lerEstado(chatId);
    await gravarEstado(chatId, { ...depois, notificados });
    await registrar(chat, textoCliente, "handoff", {
      detected_intent: `Chamou o operador: ${decisao.motivo}`,
      reply_text: decisao.resumo || null,
      collected_data: { setor: decisao.setor, cliente: cliente?.nome ?? null },
    });
  } finally {
    emAndamento.delete(chatId);
  }
}

/** "Devolver ao robô": tira a pausa e, se o cliente estiver esperando, o robô responde já. */
export async function devolverAoRobo(chatId: string): Promise<void> {
  const cfg = await lerConfig();
  const { agente } = await lerEstado(chatId);
  await gravarEstado(chatId, { ...agente, pausado: false, chamou_operador: false, motivo: null, resumo: null, escalado_em: null, notificados: [], devolvido_em: new Date().toISOString(), respostas: 0 });
  if (!cfg || !agenteDisponivel(cfg)) return;
  const mensagens = await mensagensDaConversa(chatId);
  if (clienteEsperandoResposta(mensagens)) await agendarAgente(chatId, cfg, 1500);
}

/** Situação do robô na conversa para a tela (botão no topo do chat). */
export async function situacaoDoRoboNaConversa(chatId: string): Promise<{ pausado: boolean; motivo: string | null; resumo: string | null }> {
  const { agente, chat } = await lerEstado(chatId);
  if (!chat) return { pausado: false, motivo: null, resumo: null };
  return situacaoAgente(agente, await mensagensDaConversa(chatId), chat.robo_ativo_em);
}
