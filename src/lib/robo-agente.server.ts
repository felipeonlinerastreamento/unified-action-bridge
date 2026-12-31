/**
 * Robô de atendimento em modo conversa (agente). Server-only.
 *
 * Fluxo: o webhook chama `agendarAgente` a cada mensagem do cliente; depois de alguns segundos
 * (para juntar mensagens seguidas) `processarAgente` lê a conversa, consulta os dados do cliente
 * com ferramentas e faz UMA coisa: responde (assinado como o responsável pela conversa) ou chama
 * o operador por pop-up (o cliente recebe só um aviso curto de espera, uma vez por atendimento)
 * e pausa nesta conversa até alguém devolver.
 * O scanner de um minuto (`processarAgentesPendentes`) é a rede de segurança se o servidor reiniciar.
 * Regras puras em robo-agente.ts.
 */

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assinarComoResponsavel, nomeDaEmpresa } from "@/lib/bot-aprendizado";
import { assignIfNeeded, operatorNameFor } from "@/lib/bot-auto-reply.server";
import { iaComFerramentas, iaFerramentasDisponivel } from "@/lib/ia.server";
import {
  FERRAMENTAS_AGENTE,
  FERRAMENTAS_FINAIS,
  clienteEsperandoResposta,
  esperaAgente,
  historicoComOrientacao,
  historicoParaIa,
  instrucoesComEnsinos,
  mensagensDoAtendimentoAtual,
  lerCoordenadas,
  lerDecisao,
  mensagemAoChamarOperador,
  mensagemParcial,
  resumoDaParcial,
  precisaEscalar,
  precisaSegundoAviso,
  destinosSegundoAviso,
  minutosSegundoAviso,
  mensagensDoClienteDesde,
  equipeAcabouDeFalar,
  simulacaoJaChamou,
  mesmoTelefone,
  promptAgente,
  respostaPermitida,
  situacaoAgente,
  fechamentoDoCliente,
  jaAgradeceu,
  cortesia,
  ajustarMaiusculas,
  aguardandoTexto,
  esperaPeloTexto,
  jaCumprimentou,
  tirarCumprimento,
  comecaComCumprimento,
  respostaAoCumprimento,
  nomeApresentado,
  perguntouComoEsta,
  pendentesDoCliente,
  pedidoUrgente,
  PEDACOS_URGENTES,
  urgenteSemResposta,
  rouboSemResposta,
  destinosDoRoubo,
  pedidoSobreRobo,
  ofertaDeAtendente,
  avisoDeTransferencia,
  variacoesTelefone,
  resumoHistorico,
  historicoGuardado,
  DIAS_HISTORICO,
  type ChamadoHistorico,
  type ClienteIdentificado,
  type DecisaoAgente,
  type EstadoAgente,
  type MensagemConversa,
  DIAS_NOVO_ATENDIMENTO,
  finalDoTelefone,
  motivoParaNaoRetomar,
  ehGrupo,
  precisaRetomar,
  notaDaRetomada,
  mensagemHumana,
  enderecoCompleto,
  variacoesEndereco,
  bairroECidade,
  linkMaps,
  coordenadasDoLinkMaps,
  lugarDoLinkMaps,
  empresaDosChamados,
  boletosDoGsystem,
  cnpjDoTexto,
  FERRAMENTAS_SO_PELO_TELEFONE,
  mensagemAutomatica,
  roboPodeEncerrar,
  respostaSemBoleto,
  faturasVazias,
  trocarPorSemBoleto,
  proximoPassoSemResposta,
  ROBO_NOME,
  ROBO_USUARIO_ID,
} from "@/lib/robo-agente";
import {
  ASSUNTOS_SIMPLES,
  ESPERA_SIMPLES_MS,
  MOTIVO_CUMPRIMENTO,
  lerAssuntosSimples,
  podeResponderSimples,
  soCumprimentouENadaMais,
  textoSimples,
  type AssuntoSimples,
} from "@/lib/robo-simples";
import { loadZapiChannel, zapiSendMedia, zapiSendText } from "@/lib/zapi.server";
import { chaveEmpresa } from "@/lib/reconnect";
import { gsystemApiFetch } from "@/lib/gsystem-api.server";
import { caminhoFaturasComNotas, escolherNota, nomeArquivoNota, notasDasFaturas, notasParaIa, parecePdf, type NotaDaFatura } from "@/lib/robo-nota-fiscal";
import {
  FERRAMENTAS_AGENDAMENTO,
  NOME_SERVICO,
  calcularTaxa,
  distanciaEstimadaKm,
  haversineKm,
  hojeBrasilia,
  lerFicha,
  pendenciasDaFicha,
  conferirLocalDaVisita,
  proximoHorarioLivre,
  promptAgendamento,
  resumoFicha,
  formatarReais,
  type ConfigAgendamento,
  type FichaAgendamento,
  type Taxa,
} from "@/lib/robo-agendamento";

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
  roubo_avisar_user_ids?: string[] | null;
  agendamento_ativo?: boolean;
  agendamento_base_endereco?: string | null;
  agendamento_base_lat?: number | null;
  agendamento_base_lng?: number | null;
  agendamento_raio_km?: number | null;
  agendamento_valor_km?: number | null;
  agendamento_ida_volta?: boolean;
  padrao_escrita?: string | null;
  observe_only?: boolean;
  is_enabled?: boolean;
  permite_teste_manual?: boolean;
  /** Robô ligado no canal inteiro do Seu Instalador (outra empresa), sem habilitar conversa por conversa. */
  robo_seu_instalador_ativo?: boolean;
  /** Minutos de espera sem resposta da equipe para o robô entrar sozinho na conversa (vazio = desligado). */
  robo_auto_ligar_minutos?: number | null;
  /** Minutos para o robô voltar quando o operador entrou e saiu sem responder ao cliente (vazio = desligado). */
  robo_volta_operador_minutos?: number | null;
  /** O robô puxa a conversa quando o cliente liga e recebe o aviso de que o número não aceita ligações. */
  robo_atende_ligacao?: boolean;
  /** Assuntos simples que o robô responde mesmo sem estar habilitado na conversa (Online; vazio = desligado). */
  robo_simples_assuntos?: string[] | null;
  /** Minutos sem resposta do cliente a uma pergunta do robô para ele cobrar uma vez (0 = desligado). */
  follow_up_minutes?: number | null;
  start_hour?: string | null;
  end_hour?: string | null;
};

export function agenteDisponivel(cfg: ConfigAgente | null | undefined): boolean {
  return !!cfg?.modo_agente && iaFerramentasDisponivel();
}

async function lerConfig(): Promise<ConfigAgente | null> {
  const { data } = await db.from("bot_auto_reply_settings").select("*").order("created_at", { ascending: true }).limit(1).maybeSingle();
  return data ?? null;
}

type ContextoEmpresa = { outra: string | null; setor: string | null };

/** Empresa do canal da conversa: canal com `empresa` (ex.: Seu Instalador) é de outra empresa do grupo. */
async function contextoDaEmpresa(channelId: string | null | undefined): Promise<ContextoEmpresa> {
  if (!channelId) return { outra: null, setor: null };
  const { data } = await db.from("channels").select("empresa, setor_padrao").eq("id", channelId).maybeSingle();
  const outra = String(data?.empresa ?? "").trim() || null;
  return { outra, setor: outra ? String(data?.setor_padrao ?? "").trim() || null : null };
}

async function lerEstado(chatId: string): Promise<{ bot: Record<string, any>; agente: EstadoAgente; chat: any }> {
  const { data: chat } = await db.from("zapi_chats")
    .select("id, channel_id, phone, contact_name, assigned_to, sector_name, bot_state, robo_ativo, robo_ativo_por, robo_ativo_em, closed_at, interno")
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
  await alertarUrgentesSemResposta().catch((e) => console.error("[robo-agente] urgentes", e));
  await retomarConversasEsperando().catch((e) => console.error("[robo-agente] retomada", e));
  await cobrarClientesSemResposta().catch((e) => console.error("[robo-agente] cobrança", e));
  const { data } = await db.from("zapi_chats").select("id, bot_state").not("bot_state->agente->>pendente_ate", "is", null).limit(100);
  let n = 0;
  for (const c of (data ?? []) as any[]) {
    const ate = Number(c.bot_state?.agente?.pendente_ate ?? 0);
    if (!ate || Date.now() < ate + 5000 || timers.has(c.id)) continue;
    await processarAgente(c.id).catch((e) => console.error("[robo-agente] scanner", c.id, e));
    n++;
  }
  return n;
}

/**
 * Cliente avisou algo urgente (alarme disparou, roubo, pânico) e ninguém da equipe respondeu em
 * X minutos: pop-up urgente para o responsável, o setor ou a gestão. Vale com o robô em escuta
 * também, porque só avisa a equipe (não fala com o cliente). Um alerta por mensagem urgente.
 */
async function alertarUrgentesSemResposta(): Promise<void> {
  const cfg = await lerConfig();
  if (!cfg?.modo_agente) return;
  // Pelo menos 10 min: a equipe costuma responder em 2 a 3 min, e "alarme" também aparece em pedidos comuns.
  const minutos = Math.max(10, Number(cfg.agente_escalar_minutos ?? 5) || 5);
  const desde = new Date(Date.now() - 3 * 3600_000).toISOString();
  const filtro = PEDACOS_URGENTES.flatMap((t) => [`text.ilike.%${t}%`, `transcricao.ilike.%${t}%`]).join(",");
  const { data: msgs } = await db.from("zapi_messages").select("chat_id, text, transcricao")
    .eq("from_me", false).gte("created_at", desde).or(filtro).order("created_at", { ascending: false }).limit(500);
  const urgentes = ((msgs ?? []) as any[]).filter((m) => pedidoUrgente(String(m.transcricao || m.text || "")));
  const ids = [...new Set(urgentes.map((m) => m.chat_id))].slice(0, 50);
  if (!ids.length) return;
  const { data: chats } = await db.from("zapi_chats")
    .select("id, channel_id, phone, contact_name, sector_name, assigned_to, bot_state").in("id", ids);
  const acompanham = destinosDoRoubo(cfg.roubo_avisar_user_ids);
  for (const c of (chats ?? []) as any[]) {
    if (ehGrupo(c.phone)) continue;
    const estado = (c.bot_state?.agente ?? {}) as EstadoAgente;
    // Roubo vai sempre para quem acompanha (Felipe, 28/12), mesmo com responsável ou setor na conversa.
    if (acompanham.length) {
      await avisarRoubo(c, acompanham, minutos).catch((e) => console.error("[robo-agente] aviso de roubo", e));
    }
    const urgente = urgenteSemResposta(await mensagensDaConversa(c.id), new Date(), minutos);
    if (!urgente || estado.alerta_urgente_de === urgente) continue;
    let destinos: string[] = c.assigned_to ? [c.assigned_to] : await pessoasDoSetor(c.sector_name);
    if (!destinos.length) {
      const { data: gestao } = await db.from("user_roles").select("user_id").in("role", ["admin", "gestor"]);
      destinos = [...new Set(((gestao ?? []) as any[]).map((g) => g.user_id))];
    }
    const espera = Math.round((Date.now() - Date.parse(urgente)) / 60_000);
    if (destinos.length) {
      await db.from("notifications").insert(destinos.map((user_id) => ({
        user_id,
        type: "robo_chama_operador",
        title: `Urgente: ${c.contact_name || c.phone} sem resposta há ${espera} min`,
        message: "O cliente avisou de alarme, roubo ou pânico e ninguém respondeu ainda. Abra a conversa e responda.",
        show_as_popup: true,
        metadata: { chat_id: c.id, channel_id: c.channel_id, urgente: true },
      })));
    }
    const { agente: atual } = await lerEstado(c.id);
    await gravarEstado(c.id, { ...atual, alerta_urgente_de: urgente });
  }
}

/**
 * Roubo sem resposta: pop-up próprio para as pessoas de `roubo_avisar_user_ids`, a qualquer hora, à parte
 * do aviso da equipe (que segue igual). Um por mensagem de roubo. Lê mais mensagens que o normal porque
 * o cliente em apuro costuma mandar dezenas de "oi" depois do aviso.
 */
async function avisarRoubo(c: any, destinos: string[], minutos: number): Promise<void> {
  const roubo = rouboSemResposta(await mensagensDaConversa(c.id, 200), new Date(), minutos);
  if (!roubo) return;
  const { agente } = await lerEstado(c.id);
  if (agente.alerta_roubo_de === roubo) return;
  const espera = Math.round((Date.now() - Date.parse(roubo)) / 60_000);
  const { error } = await db.from("notifications").insert(destinos.map((user_id) => ({
    user_id,
    type: "robo_chama_operador",
    title: `Roubo: ${c.contact_name || c.phone} sem resposta há ${espera} min`,
    message: "O cliente avisou de roubo ou furto e ninguém da equipe respondeu ainda. Abra a conversa.",
    show_as_popup: true,
    metadata: { chat_id: c.id, channel_id: c.channel_id, urgente: true, roubo: true },
  })));
  if (error) throw error; // sem marcar como avisado: a próxima rodada tenta de novo
  await gravarEstado(c.id, { ...agente, alerta_roubo_de: roubo });
}

/** Chamadas do robô em que ninguém entrou depois de X minutos: avisa o resto do setor. */
async function escalarChamadasSemResposta(): Promise<void> {
  const cfg = await lerConfig();
  if (!cfg?.modo_agente) return;
  const minutos = Number(cfg.agente_escalar_minutos ?? 5) || 5;
  const { data } = await db.from("zapi_chats")
    .select("id, channel_id, phone, contact_name, sector_name, assigned_to, bot_state")
    .eq("bot_state->agente->>pausado", "true").eq("bot_state->agente->>chamou_operador", "true").limit(100);
  const segundo = minutosSegundoAviso(minutos);
  for (const c of (data ?? []) as any[]) {
    const estado = (c.bot_state?.agente ?? {}) as EstadoAgente;
    if (estado.escalado_gestao_em) continue;
    if (!estado.escalado_em) {
      if (precisaEscalar(estado, await mensagensDaConversa(c.id), minutos)) await escalar(c, estado, minutos);
      continue;
    }
    const mensagens = await mensagensDaConversa(c.id);
    if (precisaSegundoAviso(estado, mensagens, segundo)) await avisarGestao(c, estado, mensagens);
  }
}

async function mensagensDaConversa(chatId: string, limite = 40): Promise<MensagemConversa[]> {
  const { data } = await db.from("zapi_messages")
    .select("from_me, is_bot_message, is_whisper, sent_by_user_id, text, transcricao, media_type, media_url, created_at")
    .eq("chat_id", chatId).order("created_at", { ascending: false }).limit(limite);
  return ((data ?? []) as MensagemConversa[]).reverse();
}

/** Empresa pelo CNPJ que o cliente digitou (telefone fora do cadastro), 23/12. */
async function empresaPorCnpj(cnpj: string): Promise<{ id: string; name: string } | null> {
  const fmt = `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
  const { data } = await db.from("companies").select("id, name, cnpj").in("cnpj", [cnpj, fmt]).limit(2);
  const lista = (data ?? []) as any[];
  return lista.length === 1 ? { id: lista[0].id, name: lista[0].name } : null;
}

async function clienteDaEmpresa(empresaId: string, porCnpj: boolean): Promise<ClienteIdentificado> {
  const { data: emp } = await db.from("companies").select("id, name, cnpj").eq("id", empresaId).maybeSingle();
  if (!emp) return null;
  return { empresaId: emp.id, nome: emp.name, cnpj: emp.cnpj ? String(emp.cnpj).replace(/\D/g, "") || null : null, contato: null, porCnpj };
}

/** Empresa do telefone: company_phones primeiro, depois os contatos da empresa. */
export async function identificarCliente(telefone: string): Promise<ClienteIdentificado> {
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
  if (!empresaId) {
    // Telefone fora do cadastro da empresa, mas com chamados abertos por ele: usa a empresa desses
    // chamados quando todos dos últimos 180 dias são da mesma (22/12).
    const desde = new Date(Date.now() - 180 * 86_400_000).toISOString();
    const { data: chamados } = await db.from("service_tickets")
      .select("company_id, contact_name, created_at")
      .in("contact_phone", variacoes).gte("created_at", desde)
      .order("created_at", { ascending: false }).limit(50);
    const achado = empresaDosChamados((chamados ?? []) as any[]);
    if (achado) { empresaId = achado.empresaId; contato = achado.contato; }
  }
  if (!empresaId) return null;
  const { data: emp } = await db.from("companies").select("id, name, cnpj").eq("id", empresaId).maybeSingle();
  if (!emp) return null;
  return { empresaId: emp.id, nome: emp.name, cnpj: emp.cnpj ? String(emp.cnpj).replace(/\D/g, "") || null : null, contato };
}

/**
 * Solicitações (chamados) dos últimos 30 dias do cliente, resumidas para o robô. Só leitura, três
 * colunas e no máximo 100 linhas; chamado uma vez por atendimento (ver historicoGuardado).
 */
async function historicoDoCliente(empresaId: string): Promise<string | null> {
  const agora = new Date();
  const desde = new Date(agora.getTime() - DIAS_HISTORICO * 86_400_000).toISOString();
  const { data } = await db.from("service_tickets")
    .select("category, status, created_at")
    .eq("company_id", empresaId).gte("created_at", desde)
    .order("created_at", { ascending: false }).limit(100);
  return resumoHistorico((data ?? []) as ChamadoHistorico[], agora);
}

/** Usa o histórico já guardado neste atendimento; só consulta os chamados na primeira vez. */
async function comHistorico(chatId: string, cliente: ClienteIdentificado, estado: EstadoAgente, inicio: string | null): Promise<{ cliente: ClienteIdentificado; estado: EstadoAgente }> {
  if (!cliente) return { cliente, estado };
  const guardado = historicoGuardado(estado, cliente.empresaId, inicio);
  if (guardado !== undefined) return { cliente: { ...cliente, historico: guardado }, estado };
  const texto = await historicoDoCliente(cliente.empresaId).catch((e) => {
    console.error("[robo-agente] histórico do cliente", e);
    return null;
  });
  const novo: EstadoAgente = { ...estado, historico: { empresa_id: cliente.empresaId, texto, em: new Date().toISOString() } };
  await gravarEstado(chatId, novo);
  return { cliente: { ...cliente, historico: texto }, estado: novo };
}

/** Respostas aprovadas da empresa da conversa: a Online não usa as do Seu Instalador, e vice-versa (23/12). */
async function exemplosAprovados(empresa: string): Promise<{ assunto: string; resposta: string }[]> {
  const { data } = await db.from("bot_auto_reply_rules").select("name, reply_text, is_enabled").eq("is_enabled", true).eq("empresa", empresa).order("priority").limit(40);
  return ((data ?? []) as any[])
    .filter((r) => String(r.reply_text ?? "").trim())
    .map((r) => ({ assunto: r.name, resposta: String(r.reply_text).split(/\n-{3,}\n/)[0].trim() }));
}

async function ensinosAprovados(empresa: string): Promise<{ situacao: string | null; texto: string }[]> {
  const { data } = await db.from("bot_agente_ensinos").select("situacao, texto").eq("status", "aprovado").eq("empresa", empresa).order("criado_em", { ascending: false }).limit(60);
  return (data ?? []) as any[];
}

// ---------- Deslocamento (agendamento) ----------

const chaveEndereco = (a: string) => a.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Endereço → coordenadas (Nominatim/OpenStreetMap), com o mesmo cache da Agenda (geocode_cache). */
async function geocodificar(endereco: string): Promise<{ lat: number; lng: number } | null> {
  const key = chaveEndereco(endereco);
  const { data: hit } = await db.from("geocode_cache").select("lat, lng, not_found").eq("address_key", key).maybeSingle();
  if (hit && !hit.not_found && hit.lat != null) return { lat: Number(hit.lat), lng: Number(hit.lng) };
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", endereco);
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", "1");
    url.searchParams.set("countrycodes", "br");
    const res = await fetch(url, { headers: { "User-Agent": "GestaoOnline/1.0 (robo-agendamento)", "Accept-Language": "pt-BR" } });
    const json: any = res.ok ? await res.json() : [];
    const p = Array.isArray(json) ? json[0] : null;
    const achado = p ? { lat: Number(p.lat), lng: Number(p.lon) } : null;
    const ok = achado && Number.isFinite(achado.lat) && Number.isFinite(achado.lng);
    await db.from("geocode_cache").upsert({ address_key: key, address: endereco, lat: ok ? achado!.lat : null, lng: ok ? achado!.lng : null, not_found: !ok }, { onConflict: "address_key" });
    return ok ? achado : null;
  } catch {
    return null;
  }
}

/** Coordenadas → endereço (Nominatim reverso), para a ficha quando o cliente manda a localização. */
async function enderecoDoPonto(p: { lat: number; lng: number }): Promise<string | null> {
  try {
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("lat", String(p.lat));
    url.searchParams.set("lon", String(p.lng));
    url.searchParams.set("format", "json");
    url.searchParams.set("zoom", "18");
    url.searchParams.set("addressdetails", "1");
    const res = await fetch(url, { headers: { "User-Agent": "GestaoOnline/1.0 (robo-agendamento)", "Accept-Language": "pt-BR" } });
    const j: any = res.ok ? await res.json() : null;
    const a = j?.address ?? {};
    const rua = [a.road, a.house_number].filter(Boolean).join(", ");
    const cidade = a.city || a.town || a.village || a.municipality || "";
    const partes = [rua, a.suburb || a.neighbourhood, cidade && a.state_code ? `${cidade} - ${a.state_code}` : cidade || a.state].filter(Boolean);
    return partes.length ? partes.join(", ") : (j?.display_name ? String(j.display_name) : null);
  } catch {
    return null;
  }
}

/**
 * Ponto de um link do Google Maps: segue os redirecionamentos do link curto (maps.app.goo.gl) até achar
 * as coordenadas no endereço; sem coordenadas, busca o nome do lugar no mapa (22/12).
 */
async function pontoDoLinkMaps(texto: string): Promise<{ lat: number; lng: number } | null> {
  const link = linkMaps(texto);
  if (!link) return null;
  let url = link;
  let lugar: string | null = null;
  for (let i = 0; i < 6; i++) {
    const achado = coordenadasDoLinkMaps(url);
    if (achado) return achado;
    lugar = lugarDoLinkMaps(url) ?? lugar;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 6000);
      const res = await fetch(url, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 (GestaoOnline robo-agendamento)" } });
      clearTimeout(t);
      const proximo = res.headers.get("location");
      if (!proximo) {
        // Sem redirecionamento: às vezes o ponto está no HTML (meta/og ou "center").
        const corpo = res.ok ? (await res.text()).slice(0, 200_000) : "";
        const centro = corpo.match(/center=(-?\d{1,2}\.\d+)%2C(-?\d{1,3}\.\d+)/);
        const noCorpo = coordenadasDoLinkMaps(corpo.match(/https?:\/\/www\.google\.[a-z.]+\/maps[^"'\s<>]+/i)?.[0] ?? "")
          ?? (centro ? coordenadasDoLinkMaps(`?q=${centro[1]},${centro[2]}`) : null);
        if (noCorpo) return noCorpo;
        break;
      }
      url = new URL(proximo, url).toString();
    } catch {
      break;
    }
  }
  return lugar ? geocodificar(lugar) : null;
}

/** Distância pela estrada (OSRM); sem rota, estimativa pela linha reta × 1,3. */
async function distanciaKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): Promise<{ km: number; estimada: boolean }> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    const json: any = res.ok ? await res.json() : null;
    const m = Number(json?.routes?.[0]?.distance);
    if (Number.isFinite(m) && m > 0) return { km: Math.round(m / 100) / 10, estimada: false };
  } catch { /* segue para a estimativa */ }
  return { km: distanciaEstimadaKm(haversineKm(a, b)), estimada: true };
}

function configAgendamento(cfg: ConfigAgente): ConfigAgendamento {
  const valor = Number(cfg.agendamento_valor_km);
  return {
    raioKm: Number(cfg.agendamento_raio_km ?? 30) || 30,
    valorKm: Number.isFinite(valor) && valor > 0 ? valor : null,
    idaVolta: !!cfg.agendamento_ida_volta,
    // Acima do raio sem taxa o robô não informa valor: passa para o Agendamento (23/12).
    informaValor: false,
  };
}

async function baseDosTecnicos(cfg: ConfigAgente): Promise<{ lat: number; lng: number } | null> {
  if (cfg.agendamento_base_lat != null && cfg.agendamento_base_lng != null) return { lat: Number(cfg.agendamento_base_lat), lng: Number(cfg.agendamento_base_lng) };
  const end = String(cfg.agendamento_base_endereco ?? "").trim();
  return end ? geocodificar(end) : null;
}

async function calcularDeslocamento(cfg: ConfigAgente, endereco: string): Promise<EstadoAgente["deslocamento"] | { erro: string }> {
  const base = await baseDosTecnicos(cfg);
  if (!base) return { erro: "Base dos técnicos sem localização. Chame o operador." };
  // Localização do WhatsApp (lat,lng): usa direto e busca o endereço para a ficha.
  // Link do Google Maps que o cliente mandou: lê o ponto do próprio link (22/12).
  const doLink = lerCoordenadas(endereco) ? null : await pontoDoLinkMaps(endereco);
  const coords = lerCoordenadas(endereco) ?? doLink;
  let ponto = coords;
  let aproximado = false;
  // O mapa erra com "ap. 402", "B: Bairro", "nº" e endereço sem UF: tenta versões mais limpas (21/12) e,
  // por último, só bairro e cidade: a distância sai aproximada, o que basta para a taxa (22/12).
  if (!ponto) {
    const soBairro = bairroECidade(endereco);
    for (const v of variacoesEndereco(endereco)) {
      ponto = await geocodificar(v);
      if (ponto) { aproximado = v === soBairro; break; }
    }
  }
  if (!ponto) {
    return enderecoCompleto(endereco)
      ? { erro: "Não achei no mapa, mas o endereço que o cliente passou está completo. NÃO peça o endereço de novo e não diga que não achou: siga coletando o que falta e, com a ficha pronta, chame o operador do Agendamento, que confere o deslocamento." }
      : { erro: "Não achei esse endereço no mapa. Peça numa pergunta só o que falta (rua, número, bairro ou cidade), ou a localização pelo WhatsApp." };
  }
  const enderecoFinal = coords
    ? `${(await enderecoDoPonto(coords)) ?? "Localização enviada"} (localização ${coords.lat},${coords.lng})`
    : endereco;
  const d = await distanciaKm(base, ponto);
  const taxa = calcularTaxa(d.km, configAgendamento(cfg));
  return { endereco: enderecoFinal, lat: ponto.lat, lng: ponto.lng, distanciaIdaKm: taxa.distanciaIdaKm, estimada: d.estimada || aproximado, cobra: taxa.cobra, kmCobrados: taxa.kmCobrados, valor: taxa.valor, foraDaRegiao: !!taxa.foraDaRegiao };
}

/**
 * Situação de um veículo do cliente (mesma leitura do teste de instalação). A placa precisa ser da empresa:
 * o cliente do veículo no GSystem bate com o nome da empresa ou de um cliente do Reconnect ligado a ela.
 */
async function situacaoDoVeiculo(entrada: any, cliente: NonNullable<ClienteIdentificado>): Promise<unknown> {
  const placa = String(entrada?.placa ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (placa.length < 6) return { erro: "Peça a placa do veículo." };
  const { findVeiculoByPlaca } = await import("@/lib/estoque-vinculos.server");
  const v: any = await findVeiculoByPlaca(placa).catch(() => null);
  if (!v) return { erro: "Placa não encontrada no cadastro. Confirme a placa com o cliente." };
  const { data: emp } = await db.from("companies").select("name").eq("id", cliente.empresaId).maybeSingle();
  const { data: rcs } = await db.from("rc_clients").select("name").eq("company_id", cliente.empresaId).limit(20);
  const nomes = [emp?.name, ...((rcs ?? []) as any[]).map((x) => x.name)].filter(Boolean).map((n) => chaveEmpresa(String(n)));
  const dono = chaveEmpresa(String(v.Cliente ?? ""));
  if (!dono || !nomes.includes(dono)) return { erro: "Essa placa não está no cadastro deste cliente. Confirme a placa; se o cliente insistir, chame o operador." };
  const { executarTeste } = await import("@/lib/teste-instalacao.server");
  const { resultado } = await executarTeste({ placa, equipamento: null, retirado: null });
  const r = resultado.rastreador;
  if (!r) return { placa, situacao: resultado.semPosicao ? "Sem posição nas últimas horas" : "Não consegui ler a plataforma agora", detalhe: resultado.erroRastreador };
  const min = r.ultimaEm ? Math.max(0, Math.round((Date.now() - Date.parse(r.ultimaEm)) / 60_000)) : null;
  return {
    placa,
    comunicando: min !== null && min <= 30,
    ultima_comunicacao: r.ultimaEm ? `há ${min} min (${new Date(r.ultimaEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })})` : null,
    ignicao: r.ignicao == null ? null : r.ignicao ? "ligada" : "desligada",
    plataforma: r.plataforma,
  };
}

/** Executa uma ferramenta de consulta. Tudo só leitura e só do cliente identificado. */
async function executarFerramenta(nome: string, entrada: any, cliente: ClienteIdentificado, chat: any, escuta = false): Promise<unknown> {
  if (!cliente) return { erro: "Cliente não identificado pelo telefone. Peça o CNPJ e use identificar_por_cnpj; sem isso não informe dados." };
  if (cliente.porCnpj && FERRAMENTAS_SO_PELO_TELEFONE.has(nome)) {
    return { erro: "Cliente identificado só pelo CNPJ digitado: posição, placas e dados do cadastro ficam com a equipe. Chame o operador com o pedido." };
  }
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
  if (nome === "situacao_do_veiculo") return situacaoDoVeiculo(entrada, cliente);
  if (nome === "faturas_em_aberto") {
    if (!cliente.cnpj) return { erro: "Empresa sem CNPJ cadastrado." };
    // Direto do GSystem: traz a linha digitável, o Pix e o link, que o Financeiro local não guarda (23/12).
    try {
      const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
      const resp = await gsystemApiFetch(`/faturas/${encodeURIComponent(cliente.cnpj)}`);
      const faturas = boletosDoGsystem(resp);
      return faturas.length ? { faturas, fonte: "GSystem" }
        : { faturas: [], fonte: "GSystem", aviso: "Nenhuma fatura em aberto. Diga ao cliente que não há boleto em aberto e pergunte se pode ajudar em algo mais." };
    } catch (e: any) {
      // 404 do GSystem = cliente sem fatura em aberto (31/12).
      if (/\[404\]/.test(String(e?.message ?? e))) return { faturas: [], fonte: "GSystem", aviso: "Nenhuma fatura em aberto. Diga ao cliente que não há boleto em aberto e pergunte se pode ajudar em algo mais." };
      console.error("[robo-agente] faturas GSystem", e);
    }
    const { data } = await db.from("fin_lancamentos")
      .select("vencimento, valor, linha_digitavel, numero_documento, status")
      .eq("tipo", "receber").eq("documento_contraparte", cliente.cnpj).neq("status", "pago").neq("status", "cancelado")
      .order("vencimento", { ascending: true }).limit(12);
    return { faturas: (data ?? []).map((f: any) => ({ vencimento: f.vencimento, valor: f.valor, linha_digitavel: f.linha_digitavel, documento: f.numero_documento })) };
  }
  if (nome === "notas_fiscais") {
    if (!cliente.cnpj) return { erro: "Empresa sem CNPJ/CPF cadastrado." };
    const notas = await notasDoGsystem(cliente.cnpj);
    return notas.length
      ? { notas: notasParaIa(notas) }
      : { notas: [], aviso: "Nenhuma nota nas faturas em aberto com boleto deste cliente (o GSystem só devolve essas)." };
  }
  if (nome === "enviar_nota_fiscal") {
    if (!cliente.cnpj) return { erro: "Empresa sem CNPJ/CPF cadastrado." };
    const escolha = escolherNota(await notasDoGsystem(cliente.cnpj), entrada?.numero);
    if ("erro" in escolha) return escolha;
    // Na escuta nada sai para o cliente: a simulação segue como se o PDF tivesse ido (28/12).
    if (escuta) return { enviado: true, numero: escolha.numero, arquivo: nomeArquivoNota(escolha.numero) };
    return enviarNotaAoCliente(chat, escolha);
  }
  if (nome === "chamados_abertos") {
    const { data } = await db.from("service_tickets")
      .select("protocol_number, category, subcategory_name, status, tech_stage, plate, created_at")
      .eq("company_id", cliente.empresaId).in("status", ["aberto", "em_andamento", "reaberto"])
      .order("created_at", { ascending: false }).limit(10);
    // Visitas com data: termos de serviço da empresa (dia do serviço do Seu Instalador e aceite), 23/12.
    const ontem = new Date(Date.now() - 86_400_000).toISOString();
    const { data: termos } = await db.from("technical_service_terms")
      .select("plate, service_label, status, si_data_servico, cancelled_at, superseded_by, is_teste")
      .eq("company_id", cliente.empresaId).is("cancelled_at", null).is("superseded_by", null)
      .or(`si_data_servico.gte.${ontem},status.in.(enviada,pendente)`)
      .order("created_at", { ascending: false }).limit(10);
    const visitas = ((termos ?? []) as any[]).filter((t) => !t.is_teste).map((t) => ({
      placa: t.plate, servico: t.service_label,
      termo: t.status === "aceito" ? "aceito" : "aguardando aceite do cliente",
      data_do_servico: t.si_data_servico ? new Date(t.si_data_servico).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : null,
    }));
    return { chamados: data ?? [], visitas };
  }
  return { erro: `Ferramenta desconhecida: ${nome}` };
}

/** Notas fiscais das faturas em aberto do cliente no GSystem (404 = cliente sem faturas em aberto). */
async function notasDoGsystem(documento: string): Promise<NotaDaFatura[]> {
  try {
    return notasDasFaturas(await gsystemApiFetch(caminhoFaturasComNotas(documento)));
  } catch (e: any) {
    if (/\[404\]/.test(String(e?.message ?? e))) return [];
    throw e;
  }
}

const PDF_MAX_BYTES = 10 * 1024 * 1024;

/** Baixa o PDF pelo link temporário do GSystem e manda como documento na conversa. */
async function enviarNotaAoCliente(chat: any, nota: NotaDaFatura): Promise<unknown> {
  if (!nota.pdfUrl) return { erro: `A nota ${nota.numero} está sem PDF no GSystem (pode ser NF-e de produto). Chame o operador.` };
  const res = await fetch(nota.pdfUrl, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return { erro: `Não consegui baixar o PDF da nota ${nota.numero} (HTTP ${res.status}). Chame o operador.` };
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > PDF_MAX_BYTES) return { erro: `PDF da nota ${nota.numero} grande demais para o WhatsApp. Chame o operador.` };
  if (!parecePdf(bytes)) return { erro: `O link da nota ${nota.numero} não devolveu um PDF. Chame o operador.` };
  const nomeArquivo = nomeArquivoNota(nota.numero);
  const creds = await loadZapiChannel(supabaseAdmin, chat.channel_id);
  const r: any = await zapiSendMedia(creds, chat.phone, "document", `data:application/pdf;base64,${Buffer.from(bytes).toString("base64")}`, { fileName: nomeArquivo, extension: "pdf" });
  await db.from("zapi_messages").insert({
    chat_id: chat.id,
    zapi_message_id: r?.messageId || r?.id || r?.zaapId || null,
    from_me: true,
    is_bot_message: true,
    text: `[documento] ${nomeArquivo}`,
    media_url: r?.documentUrl || null,
    media_type: "document",
    status: "sent",
  });
  return { enviado: true, numero: nota.numero, arquivo: nomeArquivo, vencimento_fatura: nota.vencimento, valor_fatura: nota.valor };
}

/** Conversa com a IA até ela escolher a ação final (responder ou chamar o operador). */
const FERRAMENTAS_AGENDA_BASE = () => [...FERRAMENTAS_AGENTE] as any[];

type DecisaoFinal = DecisaoAgente | { acao: "agendar"; ficha: FichaAgendamento; taxa: Taxa; deslocamento: NonNullable<EstadoAgente["deslocamento"]>; mensagemAoCliente: string; clienteNome: string | null };

async function decidir(cfg: ConfigAgente, chat: any, mensagens: MensagemConversa[], clienteInicial: ClienteIdentificado, estado: EstadoAgente, emp: ContextoEmpresa, escuta = false): Promise<DecisaoFinal> {
  let cliente = clienteInicial;
  const agendar = !!cfg.agendamento_ativo;
  // Outra empresa: só as ferramentas de agendamento e as finais (as consultas são de clientes da Online).
  const base = FERRAMENTAS_AGENDA_BASE().filter((f) => !emp.outra || FERRAMENTAS_FINAIS.has(f.name));
  const ferramentas: any[] = [...FERRAMENTAS_AGENDAMENTO.filter(() => agendar), ...base];
  let podeAgendar = !!cliente || !!emp.outra;
  let deslocamento = estado.deslocamento ?? null;
  const systemBase = promptAgente({
    padraoEscrita: cfg.padrao_escrita,
    instrucoes: instrucoesComEnsinos(cfg.agente_instrucoes, await ensinosAprovados(nomeDaEmpresa(emp.outra))),
    cliente,
    nomeContato: chat.contact_name,
    exemplos: await exemplosAprovados(nomeDaEmpresa(emp.outra)),
    orientacao: estado.orientacao ?? null,
    outraEmpresa: emp.outra,
    jaCumprimentou: jaCumprimentou(estado, mensagens),
    agora: new Date(),
  });
  const system = agendar
    ? `${systemBase}\n${promptAgendamento({ modoAgendamento: estado.modo === "agendamento", cfg: configAgendamento(cfg), hoje: hojeBrasilia(), proximoHorario: proximoHorarioLivre() })}`
    : systemBase;
  const conversa: any[] = historicoComOrientacao(historicoParaIa(mensagens), estado.orientacao, estado.nota_unica)
    .map((m) => ({ role: m.role, content: m.content }));
  if (!conversa.length) return lerDecisao(null, null);
  let consultaSemFatura = false;
  for (let rodada = 0; rodada < RODADAS_MAX; rodada++) {
    const ultima = rodada === RODADAS_MAX - 1;
    const r = await iaComFerramentas({
      recurso: "robo_agente",
      nivel: "forte",
      system,
      messages: conversa,
      tools: ultima ? ferramentas.filter((f) => FERRAMENTAS_FINAIS.has(f.name) || f.name === "registrar_agendamento") : ferramentas,
      // Alguns modelos não aceitam tool_choice "any" (obrigar ferramenta): a IA escolhe e o texto direto vira resposta.
      toolChoice: { type: "auto" },
    });
    if (!r.ok) {
      console.error("[robo-agente] IA", r.erro);
      return { acao: "chamar_operador", motivo: "Falha ao consultar a IA", resumo: r.erro ?? "", setor: null, mensagemAoCliente: "" };
    }
    const blocos: any[] = Array.isArray(r.json?.content) ? r.json.content : [];
    const usos = blocos.filter((b) => b?.type === "tool_use");
    const final = usos.find((u) => FERRAMENTAS_FINAIS.has(u.name));
    if (final) {
      const d = lerDecisao(final.name, final.input);
      // Pediu boleto e não há nada em aberto: o robô mesmo avisa o cliente, em vez de chamar a equipe (31/12).
      if (trocarPorSemBoleto(d, consultaSemFatura)) return { acao: "responder", texto: respostaSemBoleto(chat.contact_name) };
      return d;
    }
    // Agendamento: só encerra quando a ficha está completa; senão devolve o que falta e a IA segue coletando.
    const registro = agendar ? usos.find((u) => u.name === "registrar_agendamento") : null;
    if (registro) {
      const e = registro.input ?? {};
      // Com a localização do WhatsApp o cálculo já vale (o texto do endereço pode vir completado pelo cliente).
      const veioDaLocalizacao = !!deslocamento && !!lerCoordenadas(deslocamento.endereco) && !lerCoordenadas(String(e.endereco ?? ""));
      if (podeAgendar && !veioDaLocalizacao && (!deslocamento || chaveEndereco(deslocamento.endereco) !== chaveEndereco(String(e.endereco ?? "")))) {
        const calc = await calcularDeslocamento(cfg, String(e.endereco ?? ""));
        if (calc && !("erro" in calc)) deslocamento = calc;
      }
      const taxa: Taxa | null = deslocamento ? { distanciaIdaKm: deslocamento.distanciaIdaKm, cobra: deslocamento.cobra, kmCobrados: deslocamento.kmCobrados, valor: deslocamento.valor } : null;
      const falta = cliente ? pendenciasDaFicha(e, taxa)
        : emp.outra ? [...(String(e.cliente_nome ?? "").trim() ? [] : ["nome do cliente"]), ...pendenciasDaFicha(e, taxa)]
        : ["cliente identificado (empresa ou CNPJ)"];
      if (!falta.length && taxa && deslocamento) {
        if (taxa.cobra && taxa.valor == null) {
          return { acao: "chamar_operador", motivo: deslocamento.foraDaRegiao ? "Agendamento acima do raio sem taxa: conferir deslocamento e técnico parceiro" : "Agendamento com taxa de deslocamento sem valor por km configurado", resumo: resumoFicha(lerFicha(e), taxa, cliente?.nome ?? null), setor: "Agendamento", mensagemAoCliente: "" };
        }
        return { acao: "agendar", ficha: lerFicha(e), taxa, deslocamento, mensagemAoCliente: String(e.mensagem_ao_cliente ?? "").trim(),
          clienteNome: cliente?.nome ?? (String(e.cliente_nome ?? "").trim() || null) };
      }
      conversa.push({ role: "assistant", content: blocos });
      conversa.push({ role: "user", content: usos.map((u) => ({
        type: "tool_result", tool_use_id: u.id, is_error: u.id === registro.id,
        content: u.id === registro.id ? `Ficha incompleta. Falta: ${falta.join("; ")}. Continue a conversa com o cliente.` : "Não executado.",
      })) });
      continue;
    }
    if (!usos.length) {
      // Respondeu em texto, sem chamar ferramenta: vale como resposta ao cliente (passa pelo mesmo filtro).
      const texto = blocos.filter((b) => b?.type === "text").map((b) => String(b.text ?? "")).join("\n").trim();
      return texto ? { acao: "responder", texto } : lerDecisao(null, null);
    }
    conversa.push({ role: "assistant", content: blocos });
    const resultados = [];
    for (const u of usos) {
      let saida: unknown;
      try {
        if (u.name === "calcular_deslocamento") {
          const naoEDaVisita = conferirLocalDaVisita(u.input);
          const calc = !podeAgendar ? { erro: "Identifique o cliente (empresa ou CNPJ) antes de agendar." }
            : naoEDaVisita ? { erro: naoEDaVisita }
            : await calcularDeslocamento(cfg, String(u.input?.endereco ?? ""));
          if (calc && !("erro" in calc)) {
            deslocamento = calc;
            await gravarEstado(chat.id, { ...(await lerEstado(chat.id)).agente, deslocamento: calc });
            saida = {
              endereco_encontrado: calc.endereco,
              distancia_ida_km: calc.distanciaIdaKm,
              estimada: calc.estimada,
              taxa: !calc.cobra ? "sem taxa de deslocamento"
                : calc.foraDaRegiao ? { valor: null, aviso: "Acima do raio sem taxa: NÃO fale de taxa, valor nem distância ao cliente (pode haver técnico parceiro na região ou contrato sem taxa). Diga que o agendamento confere o deslocamento e chame o operador do Agendamento." }
                : calc.valor != null ? { km_cobrados: calc.kmCobrados, valor: formatarReais(calc.valor) }
                : { km_cobrados: calc.kmCobrados, valor: null, aviso: "Valor por km não configurado: chame o operador." },
            };
          } else saida = calc;
        } else if (u.name === "identificar_por_cnpj") {
          const cnpj = cnpjDoTexto(String(u.input?.cnpj ?? ""));
          if (cliente) saida = { ok: true, empresa: cliente.nome, aviso: "Cliente já identificado." };
          else if (emp.outra) saida = { erro: "Não se aplica nesta conversa." };
          else if (!cnpj) saida = { erro: "CNPJ inválido: confira os números com o cliente." };
          else {
            const achada = await empresaPorCnpj(cnpj);
            if (!achada) saida = { erro: "CNPJ não encontrado no cadastro. Chame o operador com o CNPJ e o pedido." };
            else {
              cliente = await clienteDaEmpresa(achada.id, true);
              podeAgendar = !!cliente;
              await gravarEstado(chat.id, { ...(await lerEstado(chat.id)).agente, cliente_cnpj: { empresa_id: achada.id, em: new Date().toISOString() } });
              saida = { ok: true, empresa: achada.name, aviso: "Identificado pelo CNPJ: pode tratar de faturas, chamados e agendamento. Posição, placas e acessos ficam com a equipe." };
            }
          }
        } else {
          saida = await executarFerramenta(u.name, u.input, cliente, chat, escuta);
          if (u.name === "faturas_em_aberto") consultaSemFatura = faturasVazias(saida);
        }
      }
      catch (e) { saida = { erro: e instanceof Error ? e.message : String(e) }; }
      resultados.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(saida).slice(0, 8000) });
    }
    conversa.push({ role: "user", content: resultados });
  }
  return lerDecisao(null, null);
}

/**
 * O robô encerra o atendimento que ele mesmo resolveu (23/12): protocolo finalizado em nome do Robô,
 * pesquisa de avaliação igual à da equipe (ou a mensagem de finalização, sem pesquisa) e conversa finalizada.
 * Se o cliente escrever depois, a conversa abre de novo como um atendimento novo, como hoje.
 */
async function encerrarPeloRobo(chat: any, cliente: ClienteIdentificado, d: { despedida: string; resumo: string }, inicio: string | null): Promise<void> {
  const agora = new Date().toISOString();
  const { data: ticket } = await db.from("service_tickets").insert({
    attendance_id: chat.id, channel_id: chat.channel_id ?? null, company_id: cliente?.empresaId ?? null,
    contact_phone: chat.phone ?? null, contact_name: cliente?.nome ?? chat.contact_name ?? null,
    status: "finalizado", category: "Atendimento pelo robô", notes: d.resumo,
    opened_by: ROBO_USUARIO_ID, assigned_to: ROBO_USUARIO_ID, closed_by: ROBO_USUARIO_ID, created_at: inicio ?? agora, closed_at: agora,
  }).select("id, protocol_number").single();
  const protocolo = ticket?.protocol_number != null ? String(ticket.protocol_number) : "";
  if (d.despedida) await enviarAoCliente(chat, d.despedida);

  const { data: csat } = await db.from("csat_settings").select("*").maybeSingle();
  const cesPrimeiro = !!(csat?.is_enabled && csat?.ces_ativo && csat?.ces_message);
  const pesquisa = csat?.is_enabled && csat?.message ? String(cesPrimeiro ? csat.ces_message : csat.message) : null;
  let texto = pesquisa;
  if (!texto) {
    const { data: tpl } = await db.from("zapi_message_templates").select("content").eq("key", "finalizacao").maybeSingle();
    texto = tpl?.content || "Seu atendimento foi finalizado e desde já agradecemos pela atenção.\n\nProtocolo desse atendimento: {protocolo}";
  }
  const { applyQuickReplyVars } = await import("@/lib/quick-reply-vars");
  const msg = applyQuickReplyVars(String(texto), { operatorName: ROBO_NOME, contactName: chat.contact_name ?? undefined, protocol: protocolo });
  try {
    const creds = await loadZapiChannel(supabaseAdmin, chat.channel_id);
    const r: any = await zapiSendText(creds, chat.phone, msg);
    await db.from("zapi_messages").insert({ chat_id: chat.id, zapi_message_id: r?.messageId || r?.id || r?.zaapId || null, from_me: true, is_bot_message: true, text: msg, status: "sent" });
    if (pesquisa) {
      await db.from("csat_pending").insert({
        channel_id: chat.channel_id, chat_id: chat.id, phone: String(chat.phone ?? "").replace(/\D/g, ""),
        contact_name: chat.contact_name ?? null, ticket_id: ticket?.id ?? null, protocol: protocolo || null,
        operator_user_id: ROBO_USUARIO_ID, operator_name: ROBO_NOME, ...(cesPrimeiro ? { etapa: "ces" } : {}),
      });
    }
  } catch (e) {
    console.error("[robo-agente] mensagem de encerramento falhou", chat.id, e);
  }
  const { bot } = await lerEstado(chat.id);
  await db.from("zapi_chats").update({
    status: "finalizado", assigned_to: null, closed_at: agora, closed_by_user_id: ROBO_USUARIO_ID,
    bot_state: { ...bot, agente: {} },
  }).eq("id", chat.id);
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
async function chamarOperador(chat: any, d: Extract<DecisaoAgente, { acao: "chamar_operador" }>, cliente: ClienteIdentificado, avisoAoCliente: string | null, urgente = false, parcial = false): Promise<string[]> {
  if (d.setor && !chat.assigned_to) await assignIfNeeded(chat.id, d.setor);
  const { data: atual } = await db.from("zapi_chats").select("assigned_to").eq("id", chat.id).maybeSingle();
  let destinos: string[] = atual?.assigned_to ? [atual.assigned_to] : [];
  if (!destinos.length) {
    const { data: gestao } = await db.from("user_roles").select("user_id").in("role", ["admin", "gestor"]);
    destinos = [...new Set(((gestao ?? []) as any[]).map((g) => g.user_id))];
  }
  const quem = cliente?.nome || chat.contact_name || chat.phone;
  // A resposta parcial pode trazer linha digitável e Pix: o pop-up fica com o resumo do que foi e do que falta.
  const aviso = parcial ? "\nO cliente já sabe que o restante está sendo visto." : avisoAoCliente ? `\nO cliente recebeu: "${avisoAoCliente}"` : "\nO cliente não recebeu mensagem agora (já tinha recebido o aviso de espera neste atendimento).";
  const mensagem = [`Motivo: ${d.motivo}`, d.resumo ? `\n${d.resumo}` : "", aviso, "\nAo entrar na conversa, você decide se devolve ao robô ou segue no atendimento."].join("");
  if (destinos.length) {
    await db.from("notifications").insert(destinos.map((user_id) => ({
      user_id,
      type: "robo_chama_operador",
      title: urgente ? `Urgente: ${quem} quer falar com um atendente agora` : `Robô chamou você: ${quem}`,
      message: mensagem,
      show_as_popup: true,
      metadata: { chat_id: chat.id, channel_id: chat.channel_id, ...(urgente ? { urgente: true } : {}) },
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

/**
 * Segundo e último aviso: mesmo depois do pop-up ao setor ninguém escreveu na conversa. Vai só para o
 * responsável da conversa (sem responsável: o setor; sem ninguém no setor: a gestão ativa), dizendo
 * há quanto tempo e se o cliente escreveu de novo. Regra em `destinosSegundoAviso`.
 */
async function avisarGestao(chat: any, estado: EstadoAgente, mensagens: MensagemConversa[]): Promise<void> {
  // Lê o responsável de agora: alguém pode ter assumido depois do primeiro aviso.
  const { data: atualChat } = await db.from("zapi_chats").select("assigned_to").eq("id", chat.id).maybeSingle();
  const responsavel: string | null = atualChat?.assigned_to ?? chat.assigned_to ?? null;
  const setor = responsavel ? [] : await pessoasDoSetor(chat.sector_name);
  let gestaoAtiva: string[] = [];
  if (!responsavel && !setor.length) {
    const { data: gestao } = await db.from("user_roles").select("user_id").in("role", ["admin", "gestor"]);
    const ids = [...new Set(((gestao ?? []) as any[]).map((g) => g.user_id))];
    if (ids.length) {
      const { data: perfis } = await db.from("profiles").select("user_id, is_active").in("user_id", ids);
      gestaoAtiva = ((perfis ?? []) as any[]).filter((p) => p.is_active !== false).map((p) => p.user_id);
    }
  }
  const destinos = destinosSegundoAviso(responsavel, setor, gestaoAtiva);
  const espera = Math.round((Date.now() - Date.parse(String(estado.pausado_em))) / 60_000);
  const novas = mensagensDoClienteDesde(mensagens, estado.pausado_em);
  if (destinos.length) {
    const linhas = [
      `Ninguém da equipe respondeu desde que o robô chamou, nem depois do aviso ao setor.`,
      estado.aviso_espera_em ? "O cliente ouviu que já íamos atualizá-lo." : "",
      novas ? `O cliente escreveu ${novas === 1 ? "mais 1 mensagem" : `mais ${novas} mensagens`} nesse tempo.` : "",
      `Motivo: ${estado.motivo ?? "-"}`,
      estado.resumo ? `\n${estado.resumo}` : "",
    ].filter(Boolean);
    await db.from("notifications").insert(destinos.map((user_id) => ({
      user_id,
      type: "robo_chama_operador",
      title: `Cliente sem resposta há ${espera} min: ${chat.contact_name || chat.phone}`,
      message: linhas.join("\n"),
      show_as_popup: true,
      metadata: { chat_id: chat.id, channel_id: chat.channel_id, urgente: true },
    })));
  }
  const { agente: atual } = await lerEstado(chat.id);
  const ja = new Set(atual.notificados ?? []);
  await gravarEstado(chat.id, { ...atual, escalado_gestao_em: new Date().toISOString(), notificados: [...ja, ...destinos.filter((d) => !ja.has(d))] });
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

/** Texto da resposta simples: o cumprimento que já está no ar ou a resposta aprovada no cadastro da Online. */
async function textoDoAssuntoSimples(assunto: AssuntoSimples, chatId: string, mensagens: MensagemConversa[], estado: EstadoAgente): Promise<string> {
  const doCliente = mensagens.filter((m) => !m.from_me).map((m) => String(m.text ?? "")).join("\n");
  const cumprimento = respostaAoCumprimento({ semente: chatId, nome: nomeApresentado(doCliente), perguntouComoEsta: perguntouComoEsta(doCliente) });
  if (assunto === "cumprimento") return jaCumprimentou(estado, mensagens) ? "" : cumprimento;
  const regra = ASSUNTOS_SIMPLES.find((a) => a.key === assunto)?.regra;
  if (!regra) return "";
  const { data } = await db.from("bot_auto_reply_rules").select("reply_text")
    .eq("name", regra).eq("is_enabled", true).eq("empresa", nomeDaEmpresa(null)).limit(1).maybeSingle();
  const saudar = !jaCumprimentou(estado, mensagens) && mensagens.some((m) => !m.from_me && comecaComCumprimento(m.text));
  return textoSimples(String(data?.reply_text ?? ""), saudar ? (/^(Bom dia|Boa tarde|Boa noite)/.exec(cumprimento)?.[0] ?? null) : null);
}

/**
 * Resposta simples com o robô desligado na conversa. Devolve true quando cuidou da rodada (respondeu ou
 * está esperando o cliente terminar de escrever). Sem assunto ligado, fora do horário ou na dúvida, devolve
 * false e a escuta segue só simulando. Nunca liga o robô na conversa: a mensagem seguinte passa pelas mesmas regras.
 */
async function responderSimples(cfg: ConfigAgente, chat: any, mensagens: MensagemConversa[], estado: EstadoAgente, textoCliente: string): Promise<boolean> {
  const ligados = lerAssuntosSimples(cfg.robo_simples_assuntos);
  if (!ligados.length) return false;
  const { isWithinBotWindow } = await import("@/lib/bot-auto-reply.server");
  if (!isWithinBotWindow(cfg as any)) return false;
  if (chat.interno === true) return false; // interno ou fornecedor
  if (!podeResponderSimples({ mensagens, estado, ligados })) return false;
  // Técnicos, fornecedores, equipe, Comercial e conversa em que o atendente desligou o robô.
  if (motivoParaNaoRetomar({ ...chat, status: null }, await contatosQueNaoSaoClientes(), estado, mensagens[0]?.created_at ?? null)) return false;
  const ultimaEm = [...mensagens].reverse().find((m) => !m.from_me)?.created_at ?? null;
  if (ultimaEm && estado.esperou_texto_de !== ultimaEm) {
    await gravarEstado(chat.id, { ...estado, esperou_texto_de: ultimaEm });
    await agendarAgente(chat.id, cfg, ESPERA_SIMPLES_MS);
    return true;
  }
  // Lê de novo logo antes de falar: um atendente pode ter respondido ou desligado o robô neste instante.
  const { agente: agora, chat: atual } = await lerEstado(chat.id);
  if (!atual || atual.robo_ativo === true) return false;
  const frescas = mensagensDoAtendimentoAtual(await mensagensDaConversa(chat.id), atual.closed_at ? new Date(atual.closed_at).toISOString() : null);
  const assunto = podeResponderSimples({ mensagens: frescas, estado: agora, ligados });
  if (!assunto) return false;
  const texto = await textoDoAssuntoSimples(assunto, chat.id, frescas, agora);
  if (!texto) return false;
  const em = new Date().toISOString();
  const inicio = frescas[0]?.created_at ?? em;
  const anteriores = agora.simples_em && agora.simples_em >= inicio ? agora.simples ?? [] : [];
  // Marca antes de enviar: se o envio falhar, a equipe atende e o cliente não recebe duas vezes.
  await gravarEstado(chat.id, {
    ...agora, simples: [...anteriores, assunto], simples_em: em,
    ...(comecaComCumprimento(texto) ? { cumprimentou_em: em } : {}),
  });
  await enviarAoCliente(chat, texto);
  await registrar(chat, textoCliente, "sent", { detected_intent: `Resposta simples: ${ASSUNTOS_SIMPLES.find((a) => a.key === assunto)?.nome}`, reply_text: texto });
  if (assunto === "cumprimento") await passarDepoisDoCumprimento(chat, textoCliente, texto);
  return true;
}

/**
 * Primeiro contato (pedido do Felipe em 29/12): o cliente só cumprimentou, o robô perguntou o que ele precisa e a
 * conversa vai em seguida para uma pessoa, mesmo que o cliente não escreva mais nada. O robô não fala mais neste
 * atendimento; os avisos seguintes à equipe são os de sempre (`precisaEscalar`, `precisaSegundoAviso`).
 */
async function passarDepoisDoCumprimento(chat: any, textoCliente: string, enviado: string): Promise<void> {
  const cliente = await identificarCliente(chat.phone).catch(() => null);
  const { agente } = await lerEstado(chat.id);
  await gravarEstado(chat.id, {
    ...agente, pausado: true, chamou_operador: true, motivo: MOTIVO_CUMPRIMENTO, resumo: null,
    pausado_em: new Date().toISOString(), escalado_em: null, escalado_gestao_em: null,
  });
  const setor = chat.sector_name || "Atendimento";
  const notificados = await chamarOperador(chat, { acao: "chamar_operador", motivo: MOTIVO_CUMPRIMENTO, resumo: "", setor, mensagemAoCliente: "" }, cliente, enviado);
  const { agente: depois } = await lerEstado(chat.id);
  await gravarEstado(chat.id, { ...depois, notificados });
  await registrar(chat, textoCliente, "handoff", { detected_intent: `Chamou o operador: ${MOTIVO_CUMPRIMENTO}`, collected_data: { setor, cliente: cliente?.nome ?? null } });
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
    // Nota de uma rodada só (ligação, espera longa): usada nesta rodada e apagada do estado.
    const notaUnica = agente.nota_unica ?? null;
    let limpo: EstadoAgente = { ...agente, pendente_ate: null, forcar: false, nota_unica: null };
    await gravarEstado(chatId, limpo);
    if (!cfg || !agenteDisponivel(cfg)) return;

    const emp = await contextoDaEmpresa(chat.channel_id);
    // Outra empresa (Seu Instalador): sem escuta; atua no canal inteiro só com a chave própria
    // (dentro do expediente do robô) ou onde foi habilitado na conversa.
    const { isWithinBotWindow } = await import("@/lib/bot-auto-reply.server");
    const geral = emp.outra
      ? !!cfg.robo_seu_instalador_ativo && isWithinBotWindow(cfg as any)
      : !!cfg.is_enabled && !cfg.observe_only;
    // No Seu Instalador com a chave desligada, só vale o robô que uma pessoa ligou na conversa: o que o
    // sistema ligou sozinho (entrada por espera) não fala (21/12).
    const manual = !!cfg.permite_teste_manual && chat.robo_ativo === true
      && (!emp.outra || !!cfg.robo_seu_instalador_ativo || !!chat.robo_ativo_por);
    const escuta = !emp.outra && !geral && !manual && !!cfg.observe_only;
    if (!geral && !manual && !escuta) return;
    // Canal do Seu Instalador ligado pela chave: só clientes. Técnicos, parceiros, fornecedores e a equipe
    // ficam com as pessoas (18/12). Onde o operador ligou o robô na conversa, vale a escolha dele.
    if (emp.outra && !manual && motivoParaNaoRetomar({ ...chat, status: null }, await contatosQueNaoSaoClientes())) return;

    const mensagens = mensagensDoAtendimentoAtual(await mensagensDaConversa(chatId), chat.closed_at ? new Date(chat.closed_at).toISOString() : null);
    // Sem mensagem nova do cliente, só fala quando o operador pediu (ligou/devolveu com orientação).
    if (!clienteEsperandoResposta(mensagens) && !agente.forcar) return; // alguém já respondeu
    // Operador ligou o robô com orientação logo depois de escrever ao cliente: o robô espera a resposta
    // do cliente (a orientação fica guardada) em vez de mandar outra pergunta por cima da do operador.
    if (agente.forcar && equipeAcabouDeFalar(mensagens)) return;
    const ultimaDoCliente = [...mensagens].reverse().find((m) => !m.from_me);
    const textoCliente = String(ultimaDoCliente?.transcricao || ultimaDoCliente?.text || "");
    // Na escuta o robô não pausa (os operadores atendem normalmente), mas a simulação segue a
    // mesma regra do modo real: com atendente na conversa ele ficaria quieto.
    // Resposta automática de outro sistema (recesso, encerramento, menu): não responde nem chama a equipe (23/12).
    if (!agente.forcar && mensagemAutomatica(textoCliente)) {
      if (escuta) await registrar(chat, textoCliente, "simulated", { detected_intent: "Ficaria quieto: mensagem automática do contato" });
      return;
    }
    const situacao = situacaoAgente(escuta ? {} : limpo, mensagens, chat.robo_ativo_em);
    if (situacao.pausado) {
      if (escuta) {
        await registrar(chat, textoCliente, "simulated", { detected_intent: "Ficaria quieto: atendente na conversa" });
        return;
      }
      if (!limpo.pausado) await gravarEstado(chatId, { ...limpo, pausado: true, chamou_operador: false, motivo: situacao.motivo, pausado_em: new Date().toISOString() });
      return;
    }
    // Na escuta, depois de uma passagem simulada o robô ficaria pausado no modo real: fica quieto até
    // alguém da equipe escrever (uma passagem por assunto, sem gastar IA à toa).
    if (escuta && simulacaoJaChamou(limpo, mensagens)) {
      await registrar(chat, textoCliente, "simulated", { detected_intent: "Ficaria quieto: já chamou a equipe" });
      return;
    }
    // "É robô?": não nega, diz que a equipe acompanha e oferece um atendente; se o cliente aceitar
    // (ou já pedir um atendente), chama a equipe com aviso urgente.
    const sobreRobo = agente.forcar ? null : pedidoSobreRobo(mensagens);
    if (sobreRobo === "oferta") {
      const texto = ofertaDeAtendente(`${chatId}|${mensagens[0]?.created_at ?? ""}`, emp.outra ?? "Online");
      if (escuta) {
        await registrar(chat, textoCliente, "simulated", { detected_intent: "Robô (conversa)", reply_text: texto });
        return;
      }
      await enviarAoCliente(chat, texto);
      await gravarEstado(chatId, { ...limpo, respostas: (limpo.respostas ?? 0) + 1, ofereceu_atendente_em: new Date().toISOString() });
      await registrar(chat, textoCliente, "sent", { reply_text: texto });
      return;
    }

    // Cliente só confirmou ("ok", "no aguardo") ou agradeceu: nada a passar para a equipe.
    // Ao agradecimento o robô retribui uma vez por atendimento; ao resto fica quieto.
    const fechamento = agente.forcar || sobreRobo ? null : fechamentoDoCliente(mensagens);
    if (fechamento) {
      const inicio = mensagens[0]?.created_at ?? null;
      const texto = fechamento === "agradeceu" && !jaAgradeceu(limpo, inicio) ? cortesia(chatId) : null;
      // Resolveu, perguntou "algo mais?" e o cliente disse que não: o robô encerra o atendimento (23/12).
      if (roboPodeEncerrar(mensagens, limpo, false)) {
        if (escuta) {
          await registrar(chat, textoCliente, "simulated", { detected_intent: "Encerraria o atendimento", reply_text: texto });
          return;
        }
        const cli = await identificarCliente(chat.phone).catch(() => null);
        await encerrarPeloRobo(chat, cli, { despedida: texto ?? "", resumo: limpo.resumo || "Atendimento resolvido pelo robô" }, inicio);
        await registrar(chat, textoCliente, "sent", { detected_intent: "Robô encerrou o atendimento", reply_text: texto });
        return;
      }
      if (escuta) {
        await registrar(chat, textoCliente, "simulated", texto
          ? { detected_intent: "Robô (conversa)", reply_text: texto }
          : { detected_intent: "Ficaria quieto: cliente só confirmou" });
        return;
      }
      if (texto) {
        await enviarAoCliente(chat, texto);
        await gravarEstado(chatId, { ...limpo, respostas: (limpo.respostas ?? 0) + 1, cortesia_em: new Date().toISOString() });
        await registrar(chat, textoCliente, "sent", { reply_text: texto });
      }
      return;
    }

    // Robô desligado na conversa: só as respostas simples ligadas em Configurações › Robô (28/12).
    if (escuta && await responderSimples(cfg, chat, mensagens, limpo, textoCliente)) return;

    // Cliente só cumprimentou ou só mandou foto/arquivo sem explicar: espera o texto antes de responder
    // (quem manda "bom dia" e fotos costuma explicar logo depois). Uma espera por mensagem do cliente.
    const aguardando = agente.forcar || sobreRobo ? null : aguardandoTexto(mensagens);
    let pedirTexto = false;
    if (aguardando) {
      const ultimaEm = ultimaDoCliente?.created_at ?? null;
      if (ultimaEm && limpo.esperou_texto_de !== ultimaEm) {
        await gravarEstado(chatId, { ...limpo, esperou_texto_de: ultimaEm });
        await agendarAgente(chatId, cfg, esperaPeloTexto(aguardando));
        return;
      }
      const inicio = mensagens[0]?.created_at ?? null;
      if (aguardando === "cumprimento") {
        // Responde ao cumprimento uma vez por atendimento, sem IA e sem se despedir; depois espera o pedido.
        const quieto = jaCumprimentou(limpo, mensagens);
        const textos = pendentesDoCliente(mensagens).map((m) => String(m.text ?? "")).join("\n");
        const texto = quieto ? null : respostaAoCumprimento({
          semente: chatId, nome: nomeApresentado(textos), perguntouComoEsta: perguntouComoEsta(textos),
        });
        if (!texto) {
          if (escuta) await registrar(chat, textoCliente, "simulated", { detected_intent: "Ficaria quieto: já cumprimentou, esperando o pedido" });
          return;
        }
        const marcado = { ...limpo, cumprimentou_em: new Date().toISOString() };
        if (escuta) {
          await gravarEstado(chatId, marcado);
          await registrar(chat, textoCliente, "simulated", { detected_intent: "Robô (conversa)", reply_text: texto });
          return;
        }
        await enviarAoCliente(chat, texto);
        // Robô que o sistema ligou sozinho numa espera anterior (ninguém o escolheu): mesma regra do primeiro contato
        // das outras conversas da Online, passa para a equipe em seguida (29/12). Ligado por uma pessoa, segue conduzindo.
        const passar = !geral && !emp.outra && !chat.robo_ativo_por && chat.interno !== true
          && lerAssuntosSimples(cfg.robo_simples_assuntos).includes("cumprimento");
        await gravarEstado(chatId, {
          ...marcado, respostas: (limpo.respostas ?? 0) + 1,
          ...(passar ? { simples: ["cumprimento"], simples_em: marcado.cumprimentou_em } : {}),
        });
        await registrar(chat, textoCliente, "sent", { reply_text: texto });
        if (passar) await passarDepoisDoCumprimento(chat, textoCliente, texto);
        return;
      }
      // Só fotos/arquivos mesmo depois da espera: pergunta uma vez o que precisa; depois fica quieto.
      if (limpo.pediu_texto_em && (!inicio || limpo.pediu_texto_em >= inicio)) {
        if (escuta) await registrar(chat, textoCliente, "simulated", { detected_intent: "Ficaria quieto: esperando o texto do cliente" });
        return;
      }
      pedirTexto = true;
    }

    const max = Number(cfg.agente_max_respostas ?? 20) || 20;
    const pelo = emp.outra ? null : await identificarCliente(chat.phone);
    // Telefone fora do cadastro, mas o cliente já informou o CNPJ nesta conversa (23/12).
    const identificado = pelo ?? (!emp.outra && limpo.cliente_cnpj?.empresa_id ? await clienteDaEmpresa(limpo.cliente_cnpj.empresa_id, true) : null);
    const { cliente, estado: comHist } = await comHistorico(chatId, identificado, limpo, mensagens[0]?.created_at ?? null);
    limpo = comHist;
    const transferir = sobreRobo === "transferir";
    let decisao: DecisaoFinal = transferir
      ? { acao: "chamar_operador", motivo: "Cliente pediu para falar com um atendente", resumo: "", setor: null, mensagemAoCliente: avisoDeTransferencia(chatId) }
      : await decidir(cfg, chat, mensagens, cliente, { ...limpo, nota_unica: notaUnica }, emp, escuta);
    if ((limpo.respostas ?? 0) >= max && decisao.acao === "responder") {
      decisao = { acao: "chamar_operador", motivo: `Conversa longa (${max} respostas do robô)`, resumo: "", setor: null, mensagemAoCliente: "" };
    }
    if (decisao.acao === "responder") decisao = { ...decisao, texto: ajustarMaiusculas(decisao.texto) };
    // Cumprimento uma vez só: se o cliente já foi cumprimentado, tira "Boa tarde, tudo bem sim" do começo.
    const cumprimentado = jaCumprimentou(limpo, mensagens);
    if (decisao.acao === "responder" && cumprimentado) {
      const texto = tirarCumprimento(decisao.texto);
      if (!texto) {
        if (escuta) await registrar(chat, textoCliente, "simulated", { detected_intent: "Ficaria quieto: só cumprimentaria de novo", reply_text: decisao.texto });
        return;
      }
      decisao = { ...decisao, texto };
    }
    if (decisao.acao === "agendar" && cumprimentado && decisao.mensagemAoCliente) {
      decisao = { ...decisao, mensagemAoCliente: tirarCumprimento(decisao.mensagemAoCliente) };
    }
    const agoraIso = new Date().toISOString();
    if (decisao.acao === "responder") {
      limpo = {
        ...limpo,
        ...(!cumprimentado && comecaComCumprimento(decisao.texto) ? { cumprimentou_em: agoraIso } : {}),
        ...(pedirTexto ? { pediu_texto_em: agoraIso } : {}),
      };
    }
    if (decisao.acao === "responder" && !respostaPermitida(decisao.texto)) {
      decisao = { acao: "chamar_operador", motivo: "O robô não soube responder", resumo: "", setor: null, mensagemAoCliente: "" };
    }

    // Mais de um pedido e só parte com resposta: o cliente recebe essa parte e a equipe fica com o resto (28/12).
    const parcial = decisao.acao === "chamar_operador" ? decisao.parcial : null;
    const textoParcial = mensagemParcial(parcial, mensagens, cumprimentado);

    if (escuta) {
      if (decisao.acao !== "responder") await gravarEstado(chatId, { ...limpo, simulou_chamada_em: new Date().toISOString() });
      else if (limpo.cumprimentou_em === agoraIso || limpo.pediu_texto_em === agoraIso) await gravarEstado(chatId, limpo);
      await registrar(chat, textoCliente, "simulated", {
        detected_intent: decisao.acao === "responder" ? "Robô (conversa)" : decisao.acao === "agendar" ? "Agendamento (ficha pronta)" : `Chamaria o operador: ${decisao.motivo}`,
        reply_text: decisao.acao === "responder" ? decisao.texto : decisao.acao === "agendar" ? resumoFicha(decisao.ficha, decisao.taxa, cliente?.nome ?? null) : [textoParcial ? `Responderia ao cliente: ${textoParcial}` : "", resumoDaParcial(parcial, decisao.resumo, !!textoParcial)].filter(Boolean).join("\n\n") || null,
      });
      return;
    }

    if (decisao.acao === "agendar") {
      await entregarAgendamento(chat, cliente, decisao, limpo, textoCliente, emp);
      return;
    }

    if (decisao.acao === "responder") {
      await enviarAoCliente(chat, decisao.texto);
      await gravarEstado(chatId, { ...limpo, respostas: (limpo.respostas ?? 0) + 1 });
      await registrar(chat, textoCliente, "sent", { reply_text: decisao.texto });
      return;
    }

    // Cliente nunca fica no silêncio: um aviso curto de espera, no máximo um por atendimento.
    // Quem aceitou o atendente sempre ouve que a equipe já foi chamada.
    const aviso = transferir ? decisao.mensagemAoCliente : textoParcial ?? mensagemAoChamarOperador(limpo, mensagens[0]?.created_at ?? null, decisao.mensagemAoCliente);
    let avisoEnviado: string | null = null;
    if (aviso) {
      try {
        await enviarAoCliente(chat, aviso);
        avisoEnviado = aviso;
      } catch (e) {
        console.error("[robo-agente] aviso de espera falhou", chatId, e);
      }
    }
    const parcialEnviada = !!textoParcial && avisoEnviado === textoParcial;
    decisao = { ...decisao, resumo: resumoDaParcial(parcial, decisao.resumo, parcialEnviada) };
    const pausadoEm = new Date().toISOString();
    await gravarEstado(chatId, {
      ...limpo, pausado: true, chamou_operador: true, motivo: decisao.motivo, resumo: decisao.resumo || null, pausado_em: pausadoEm, escalado_em: null, escalado_gestao_em: null,
      ...(parcialEnviada && !cumprimentado && comecaComCumprimento(textoParcial) ? { cumprimentou_em: pausadoEm } : {}),
      aviso_espera_em: avisoEnviado ? pausadoEm : (limpo.aviso_espera_em ?? null),
    });
    const notificados = await chamarOperador(chat, emp.setor ? { ...decisao, setor: emp.setor } : decisao, cliente, avisoEnviado, transferir, parcialEnviada);
    const { agente: depois } = await lerEstado(chatId);
    await gravarEstado(chatId, { ...depois, notificados });
    await registrar(chat, textoCliente, "handoff", {
      detected_intent: `Chamou o operador: ${decisao.motivo}`,
      reply_text: decisao.resumo || null,
      collected_data: { setor: decisao.setor, cliente: cliente?.nome ?? null, ...(parcialEnviada ? { resposta_parcial: textoParcial } : {}) },
    });
  } finally {
    emAndamento.delete(chatId);
  }
}

/** Grava a ficha, confirma ao cliente, avisa o setor Agendamento por pop-up e pausa o robô na conversa. */
async function entregarAgendamento(
  chat: any,
  cliente: ClienteIdentificado,
  d: Extract<DecisaoFinal, { acao: "agendar" }>,
  estado: EstadoAgente,
  textoCliente: string,
  emp: ContextoEmpresa,
): Promise<void> {
  const nomeCliente = d.clienteNome ?? cliente?.nome ?? chat.contact_name ?? null;
  const resumo = resumoFicha(d.ficha, d.taxa, emp.outra ? `${nomeCliente ?? "Cliente"} (${emp.outra})` : nomeCliente);
  const setor = emp.setor || "Agendamento";
  const { data: ag } = await db.from("bot_agendamentos").insert({
    chat_id: chat.id, channel_id: chat.channel_id, company_id: cliente?.empresaId ?? null, cliente_nome: nomeCliente, empresa: emp.outra,
    servico: d.ficha.servico, endereco: d.ficha.endereco, lat: d.deslocamento.lat, lng: d.deslocamento.lng,
    distancia_km: d.taxa.distanciaIdaKm, distancia_estimada: d.deslocamento.estimada, km_cobrados: d.taxa.kmCobrados, taxa_valor: d.taxa.valor,
    aceite_taxa: d.ficha.aceiteTaxa, opcoes: d.ficha.opcoes, placas: d.ficha.placas,
    contato_nome: d.ficha.contatoNome, contato_telefone: d.ficha.contatoTelefone, observacoes: d.ficha.observacoes, resumo,
  }).select("id").maybeSingle();
  if (d.mensagemAoCliente && respostaPermitida(d.mensagemAoCliente)) await enviarAoCliente(chat, d.mensagemAoCliente);
  await assignIfNeeded(chat.id, setor);
  const pausadoEm = new Date().toISOString();
  await gravarEstado(chat.id, {
    ...estado, pausado: true, chamou_operador: true, pausado_em: pausadoEm, escalado_em: null, escalado_gestao_em: null,
    motivo: `Agendamento pronto: ${NOME_SERVICO[d.ficha.servico]}`, resumo, deslocamento: null,
  });
  let destinos = await pessoasDoSetor(setor);
  if (!destinos.length) {
    const { data: gestao } = await db.from("user_roles").select("user_id").in("role", ["admin", "gestor"]);
    destinos = [...new Set(((gestao ?? []) as any[]).map((g) => g.user_id))];
  }
  if (destinos.length) {
    await db.from("notifications").insert(destinos.map((user_id) => ({
      user_id, type: "robo_chama_operador",
      title: `Agendamento pronto${emp.outra ? ` (${emp.outra})` : ""}: ${nomeCliente || chat.phone}`,
      message: `${resumo}\n\nFicha em Agenda › Solicitações › Pedidos do robô. O cliente já foi avisado de que o agendamento vai confirmar o dia.`,
      show_as_popup: true,
      metadata: { chat_id: chat.id, channel_id: chat.channel_id, agendamento_id: ag?.id ?? null },
    })));
  }
  const { agente: depois } = await lerEstado(chat.id);
  await gravarEstado(chat.id, { ...depois, notificados: destinos });
  await registrar(chat, textoCliente, "handoff", { detected_intent: "Chamou o operador: Agendamento pronto", reply_text: resumo, collected_data: { agendamento_id: ag?.id ?? null } });
}

/** "Devolver ao robô": tira a pausa e, se o cliente estiver esperando, o robô responde já. */
export async function devolverAoRobo(chatId: string, modo?: "atendimento" | "agendamento", orientacao?: string | null): Promise<void> {
  const cfg = await lerConfig();
  const { agente } = await lerEstado(chatId);
  const temOrientacao = !!String(orientacao ?? "").trim();
  await gravarEstado(chatId, { ...agente, ...(modo ? { modo } : {}), orientacao: temOrientacao ? orientacao : (agente.orientacao ?? null), forcar: temOrientacao, pausado: false, chamou_operador: false, motivo: null, resumo: null, escalado_em: null, escalado_gestao_em: null, simulou_chamada_em: null, notificados: [], devolvido_em: new Date().toISOString(), respostas: 0, desligado_em: null });
  if (!cfg || !agenteDisponivel(cfg)) return;
  const mensagens = await mensagensDaConversa(chatId);
  if (clienteEsperandoResposta(mensagens) || temOrientacao) await agendarAgente(chatId, cfg, 1500);
}

/** Robô desligado na conversa: esquece a orientação e a pausa. */
export async function limparAgente(chatId: string): Promise<void> {
  const { agente } = await lerEstado(chatId);
  // desligado_em: o robô não volta sozinho neste atendimento (o operador escolheu desligar).
  await gravarEstado(chatId, { ...agente, orientacao: null, forcar: false, nota_unica: null, pendente_ate: null, pausado: false, chamou_operador: false, motivo: null, resumo: null, desligado_em: new Date().toISOString() });
}

/** Situação do robô na conversa para a tela (botão no topo do chat). */
export async function situacaoDoRoboNaConversa(chatId: string): Promise<{ pausado: boolean; motivo: string | null; resumo: string | null }> {
  const { agente, chat } = await lerEstado(chatId);
  if (!chat) return { pausado: false, motivo: null, resumo: null };
  return situacaoAgente(agente, await mensagensDaConversa(chatId), chat.robo_ativo_em);
}

// ---------- O robô volta sozinho, ligação recebida e cobrança do cliente (18/12) ----------

/** O robô fala de verdade com o cliente nesta conversa (geral ou ligado na conversa)? */
function atuaDeVerdade(cfg: ConfigAgente, emp: ContextoEmpresa, roboAtivo: boolean, janela: boolean): boolean {
  const geral = emp.outra ? !!cfg.robo_seu_instalador_ativo && janela : !!cfg.is_enabled && !cfg.observe_only;
  return geral || (!!cfg.permite_teste_manual && roboAtivo);
}

/**
 * Números que não são de clientes esperando atendimento (final de 8 dígitos → por quê): técnicos do
 * cadastro do chat, contatos de fornecedores e oportunidades do Comercial em negociação.
 */
/** Técnicos, fornecedores e equipe (pelo final do telefone): conversas internas, que não ensinam o robô. */
export async function contatosInternos(): Promise<Map<string, string>> {
  const mapa = await contatosQueNaoSaoClientes();
  for (const [f, motivo] of [...mapa]) if (motivo.startsWith("oportunidade")) mapa.delete(f);
  return mapa;
}

async function contatosQueNaoSaoClientes(): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  const por = (fone: unknown, motivo: string) => {
    const f = finalDoTelefone(String(fone ?? ""));
    if (f && !mapa.has(f)) mapa.set(f, motivo);
  };
  const [tec, forn, opp, equipe] = await Promise.all([
    db.from("chat_technicians").select("phone, contact_phone").limit(2000),
    db.from("purchase_supplier_contacts").select("phone").limit(2000),
    db.from("crm_opportunities").select("contact_phone").eq("status", "open").limit(5000),
    // profiles não tem telefone: o da equipe fica no RH (antes esta consulta falhava e a equipe não era reconhecida).
    db.from("rh_colaboradores").select("telefone").not("telefone", "is", null).is("data_desligamento", null).limit(2000),
  ]);
  for (const t of (tec.data ?? []) as any[]) { por(t.phone, "técnico cadastrado"); por(t.contact_phone, "técnico cadastrado"); }
  for (const f of (forn.data ?? []) as any[]) por(f.phone, "fornecedor");
  for (const o of (opp.data ?? []) as any[]) por(o.contact_phone, "oportunidade em negociação no Comercial");
  for (const u of (equipe.data ?? []) as any[]) por(u.telefone, "equipe interna");
  return mapa;
}

/** Nota interna na conversa para a equipe saber por que o robô entrou. */
async function notaParaEquipe(chatId: string, texto: string): Promise<void> {
  await db.from("zapi_messages").insert({ chat_id: chatId, from_me: true, is_whisper: true, text: texto, status: "sent" });
}

/** Liga o robô na conversa (quando precisa) e agenda a rodada com a nota de uma vez só. */
async function entrarNaConversa(chat: any, cfg: ConfigAgente, extra: Partial<EstadoAgente>, ligar: boolean, esperaMs = 1500): Promise<void> {
  const agora = new Date().toISOString();
  if (ligar && chat.robo_ativo !== true) {
    await db.from("zapi_chats").update({ robo_ativo: true, robo_ativo_por: null, robo_ativo_em: agora }).eq("id", chat.id);
  }
  const { agente } = await lerEstado(chat.id);
  await gravarEstado(chat.id, {
    ...agente, ...extra, forcar: true, pausado: false, chamou_operador: false, motivo: null, resumo: null,
    escalado_em: null, escalado_gestao_em: null, simulou_chamada_em: null, notificados: [], devolvido_em: agora, respostas: 0,
  });
  await agendarAgente(chat.id, cfg, esperaMs);
}

let ultimaRetomada = 0;

/**
 * O robô volta (ou entra) sozinho: (1) cliente há X minutos sem resposta da equipe; (3) o operador entrou,
 * pausou o robô e saiu sem responder ao cliente por X minutos. Só no horário do robô, uma vez por espera,
 * fora técnicos, fornecedores, a equipe e o Comercial em negociação. No canal do Seu Instalador, só com a
 * chave do canal ligada. Roda a cada 5 minutos.
 */
async function retomarConversasEsperando(): Promise<void> {
  if (Date.now() - ultimaRetomada < 5 * 60_000) return;
  ultimaRetomada = Date.now();
  const cfg = await lerConfig();
  if (!cfg || !agenteDisponivel(cfg)) return;
  const minutosEspera = Number(cfg.robo_auto_ligar_minutos ?? 0) || 0;
  const minutosOperador = Number(cfg.robo_volta_operador_minutos ?? 0) || 0;
  if (minutosEspera <= 0 && minutosOperador <= 0) return;
  const { isWithinBotWindow } = await import("@/lib/bot-auto-reply.server");
  if (!isWithinBotWindow(cfg as any)) return;
  const { data } = await db.from("zapi_chats")
    .select("id, channel_id, phone, contact_name, sector_name, status, assigned_to, bot_state, robo_ativo, robo_ativo_em, closed_at")
    .neq("status", "finalizado")
    .gte("last_message_at", new Date(Date.now() - DIAS_NOVO_ATENDIMENTO * 86_400_000).toISOString())
    .order("last_message_at", { ascending: true }).limit(300);
  const chats = (data ?? []) as any[];
  if (!chats.length) return;
  const bloqueados = await contatosQueNaoSaoClientes();
  const empresas = new Map<string, ContextoEmpresa>();
  for (const c of chats) {
    try {
      const key = String(c.channel_id ?? "");
      if (!empresas.has(key)) empresas.set(key, await contextoDaEmpresa(c.channel_id));
      const emp = empresas.get(key)!;
      const estado = (c.bot_state?.agente ?? {}) as EstadoAgente;
      // Pré-filtro barato: grupos, Comercial, técnicos, equipe e fornecedores antes de ler mensagens.
      if (motivoParaNaoRetomar(c, bloqueados)) continue;
      // Só onde o robô pode falar de verdade: geral ligado, ou teste por conversa permitido (aí ele é ligado aqui).
      if (!atuaDeVerdade(cfg, emp, true, true)) continue;
      // Canal de outra empresa (Seu Instalador): entrar sozinho só com a chave do canal ligada (21/12).
      if (emp.outra && !cfg.robo_seu_instalador_ativo) continue;
      const mensagens = mensagensDoAtendimentoAtual(await mensagensDaConversa(c.id), c.closed_at ? new Date(c.closed_at).toISOString() : null);
      if (motivoParaNaoRetomar(c, bloqueados, estado, mensagens[0]?.created_at ?? null)) continue;
      // Só cumprimentou, o robô já perguntou o que ele precisa e passou para a equipe: não pergunta de novo.
      if (soCumprimentouENadaMais(mensagens, estado)) continue;
      const roboLigado = c.robo_ativo === true || (!emp.outra && !!cfg.is_enabled && !cfg.observe_only);
      const r = precisaRetomar(mensagens, estado, roboLigado, { minutosEspera, minutosOperador });
      if (!r) continue;
      const espera = r.minutos >= 120 ? `${Math.floor(r.minutos / 60)} h` : `${r.minutos} min`;
      await notaParaEquipe(c.id, r.regra === "operador"
        ? `🤖 O robô voltou à conversa: o cliente ficou ${espera} sem resposta depois que o atendente entrou.`
        : `🤖 O robô entrou sozinho: o cliente estava há ${espera} sem resposta da equipe.`);
      await entrarNaConversa(c, cfg, { retomou_de: r.desde, nota_unica: notaDaRetomada(r.regra, r.minutos) }, !cfg.is_enabled || !!cfg.observe_only);
      await registrar(c, "", "sent", { detected_intent: r.regra === "operador" ? `Voltou sozinho: operador saiu sem responder (${espera})` : `Entrou sozinho: cliente sem resposta (${espera})` });
    } catch (e) {
      console.error("[robo-agente] retomada", c.id, e);
    }
  }
}

/**
 * O cliente ligou e recebeu o aviso de que o número não aceita ligações: o robô já puxa a conversa e
 * pergunta do que ele precisa. Fica de fora quem não é cliente (mesmas regras da retomada), conversa com
 * atendente agindo agora, e ligações repetidas em 10 minutos. Chamado pelo webhook depois do aviso.
 */
export async function roboAtendeLigacao(chatId: string): Promise<void> {
  const cfg = await lerConfig();
  if (!cfg || !agenteDisponivel(cfg) || cfg.robo_atende_ligacao === false) return;
  const { isWithinBotWindow } = await import("@/lib/bot-auto-reply.server");
  if (!isWithinBotWindow(cfg as any)) return;
  const { agente, chat } = await lerEstado(chatId);
  if (!chat) return;
  const emp = await contextoDaEmpresa(chat.channel_id);
  if (!atuaDeVerdade(cfg, emp, true, true)) return;
  if (emp.outra && !cfg.robo_seu_instalador_ativo) return;
  // Conversa finalizada também vale: quem liga costuma estar começando um atendimento novo.
  if (motivoParaNaoRetomar({ ...chat, status: null }, await contatosQueNaoSaoClientes(), agente, null)) return;
  if (agente.ligacao_em && Date.now() - Date.parse(agente.ligacao_em) < 10 * 60_000) return;
  const mensagens = await mensagensDaConversa(chatId);
  const meiaHora = new Date(Date.now() - 30 * 60_000).toISOString();
  // Atendente conversando agora: a ligação fica com ele.
  if (mensagens.some((m) => mensagemHumana(m) && m.created_at > meiaHora)) return;
  await entrarNaConversa(chat, cfg, { ligacao_em: new Date().toISOString(), nota_unica: notaDaRetomada("ligacao") }, !cfg.is_enabled || !!cfg.observe_only, 4000);
  await registrar(chat, "📞 Ligação recebida", "sent", { detected_intent: "Puxou a conversa depois de uma ligação" });
}

/**
 * Cobrança: o robô perguntou algo e o cliente não respondeu em `follow_up_minutes` (Configurações › Robô):
 * cobra 2 vezes, manda o aviso de inatividade e encerra (23/12). Só onde o robô fala de verdade, dentro do horário
 * dele, sem pausa, por até 2 horas depois da pergunta.
 */
async function cobrarClientesSemResposta(): Promise<void> {
  const cfg = await lerConfig();
  const minutos = Number(cfg?.follow_up_minutes ?? 0) || 0;
  if (!cfg || minutos <= 0 || !agenteDisponivel(cfg)) return;
  const { isWithinBotWindow } = await import("@/lib/bot-auto-reply.server");
  if (!isWithinBotWindow(cfg as any)) return;
  const { data: inat } = await db.from("inactivity_message_settings").select("message").eq("id", "default").maybeSingle();
  const ignorar = [String(inat?.message ?? "")].filter((t) => t.trim());
  const { data } = await db.from("zapi_chats")
    .select("id, channel_id, phone, contact_name, sector_name, status, assigned_to, bot_state, robo_ativo, robo_ativo_por, closed_at")
    .neq("status", "finalizado")
    .gte("last_message_at", new Date(Date.now() - 2 * 3600_000).toISOString())
    .lte("last_message_at", new Date(Date.now() - minutos * 60_000).toISOString())
    .limit(100);
  for (const c of (data ?? []) as any[]) {
    try {
      if (ehGrupo(c.phone)) continue;
      const emp = await contextoDaEmpresa(c.channel_id);
      if (!atuaDeVerdade(cfg, emp, c.robo_ativo === true, true)) continue;
      // Seu Instalador com a chave desligada: só cobra onde uma pessoa ligou o robô na conversa (21/12).
      if (emp.outra && !cfg.robo_seu_instalador_ativo && !c.robo_ativo_por) continue;
      const estado = (c.bot_state?.agente ?? {}) as EstadoAgente;
      const mensagens = await mensagensDaConversa(c.id);
      const passo = proximoPassoSemResposta(mensagens, estado, minutos, new Date(), ignorar);
      if (!passo) continue;
      if (passo.passo === "encerrar") {
        const atual = mensagensDoAtendimentoAtual(mensagens, c.closed_at ? new Date(c.closed_at).toISOString() : null);
        const cli = await identificarCliente(c.phone).catch(() => null);
        await encerrarPeloRobo(c, cli, { despedida: "", resumo: "Encerrado pelo robô: cliente não respondeu" }, atual[0]?.created_at ?? null);
        await registrar(c, "", "sent", { detected_intent: "Robô encerrou: cliente não respondeu" });
        continue;
      }
      await gravarEstado(c.id, { ...estado, cobrou_de: passo.pergunta, cobrancas: passo.cobrancas });
      await enviarAoCliente(c, passo.texto!);
      await registrar(c, "", "sent", {
        detected_intent: passo.passo === "inatividade" ? "Aviso de inatividade: cliente não respondeu às cobranças" : `Cobrança ${passo.cobrancas}: cliente não respondeu à pergunta do robô`,
        reply_text: passo.texto,
      });
    } catch (e) {
      console.error("[robo-agente] cobrança", c.id, e);
    }
  }
}
