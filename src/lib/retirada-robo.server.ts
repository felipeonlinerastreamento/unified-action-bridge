// Retirada avisada pelo técnico (servidor). Chamado por processarTesteInstalacao, só nas conversas com o botão
// "Teste de instalação" ligado. Grava o mesmo que a equipe grava ao finalizar na Central: chamado "Teste de
// Equipamento" (subtipo Retirada) no setor configurado (Administrativo), ligado ao protocolo de abertura, que é
// finalizado como "Serviço concluído"; depois confirma ao técnico e finaliza a conversa.
// Não mexe no estoque nem no GSystem: isso continua com o Administrativo, no chamado.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  completarRetirada, confirmacaoDaRetirada, dizQueNaoTemId, escolherProtocolo, faltaNaRetirada, lerAvisoRetirada, notasDaRetirada,
  pendenciaDoTecnico, perguntaDoQueFalta, respondeOQueFalta, textoDosIds,
  type AvisoRetirada, type FaltaRetirada, type ItemRetirado, type ProtocoloDaPlaca,
} from "@/lib/retirada-robo";
import { ROBO_USUARIO_ID } from "@/lib/robo-usuario";
import { chaveNome } from "@/lib/gsystem-mensalidades";

const db: any = supabaseAdmin;

const HORAS_AGUARDANDO = 3;
/** Técnico costuma mandar placa e ID em mensagens seguidas: espera antes de perguntar o que falta. */
export const ESPERA_ANTES_DE_PERGUNTAR = { ms: 40_000 };

type EstadoRetirada = { aviso: AvisoRetirada; mensagens: string[]; falta: Exclude<FaltaRetirada, null>; em: string };
type Chat = { id: string; phone: string; channel_id: string; contact_name: string | null; bot_state: any };

// Uma retirada por vez em cada conversa (mensagens repetidas do WhatsApp chegam juntas).
const filas = new Map<string, Promise<unknown>>();
function naFila<T>(chave: string, fn: () => Promise<T>): Promise<T> {
  const p = (filas.get(chave) ?? Promise.resolve()).catch(() => undefined).then(fn);
  const fim = p.catch(() => undefined).finally(() => { if (filas.get(chave) === fim) filas.delete(chave); });
  filas.set(chave, fim);
  return p;
}

async function salvarEstado(chatId: string, retirada: EstadoRetirada | null): Promise<void> {
  const { data } = await db.from("zapi_chats").select("bot_state").eq("id", chatId).maybeSingle();
  const { retirada: _antes, ...resto } = (data?.bot_state ?? {}) as any;
  await db.from("zapi_chats").update({ bot_state: retirada ? { ...resto, retirada } : resto }).eq("id", chatId);
}

const estadoAberto = (chat: Chat): EstadoRetirada | null => {
  const e = chat.bot_state?.retirada as EstadoRetirada | undefined;
  return e?.em && Date.now() - Date.parse(e.em) < HORAS_AGUARDANDO * 3_600_000 ? e : null;
};

async function notaParaEquipe(chatId: string, texto: string): Promise<void> {
  await db.from("zapi_messages").insert({ chat_id: chatId, from_me: true, is_whisper: true, text: texto, status: "sent" });
}

async function responder(chat: Chat, texto: string, messageId?: string | null): Promise<void> {
  const { loadZapiChannel, zapiSendText } = await import("@/lib/zapi.server");
  const creds = await loadZapiChannel(supabaseAdmin, chat.channel_id);
  const env: any = await zapiSendText(creds, chat.phone, texto, messageId ? { messageId } : undefined);
  await db.from("zapi_messages").insert({
    chat_id: chat.id, zapi_message_id: env?.messageId || env?.id || env?.zaapId || null,
    from_me: true, is_bot_message: true, text: texto, status: "sent",
  });
}

/** Mensagens do técnico depois da última resposta de uma pessoa da equipe, sem as que formam o aviso. */
async function depoisDaEquipe(chatId: string, doAviso: string[]): Promise<string[]> {
  const { data } = await db.from("zapi_messages").select("text, transcricao, from_me, is_whisper, is_bot_message, created_at")
    .eq("chat_id", chatId).gte("created_at", new Date(Date.now() - 2 * 3_600_000).toISOString())
    .order("created_at", { ascending: false }).limit(60);
  const fora = new Set(doAviso.map((t) => t.trim()));
  const out: string[] = [];
  for (const m of (data ?? []) as any[]) {
    if (m.is_whisper || (m.from_me && m.is_bot_message)) continue;
    if (m.from_me) break;
    const t = String(m.text ?? m.transcricao ?? "").trim();
    // Outra retirada na fila não é pendência: o robô registra em seguida.
    if (t && !fora.has(t) && !lerAvisoRetirada(t)) out.push(t);
  }
  return out;
}

/** Protocolos de serviço técnico abertos, com o termo mais recente de cada um. */
async function protocolosAbertos(): Promise<ProtocoloDaPlaca[]> {
  const { data, error } = await db.from("service_tickets")
    .select("id, protocol_number, plate, notes, company_id, created_at")
    .not("tech_stage", "is", null).neq("status", "finalizado").eq("is_teste", false)
    .order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const abertos = (data ?? []) as ProtocoloDaPlaca[];
  if (!abertos.length) return [];
  const { data: termos, error: e2 } = await db.from("technical_service_terms").select("ticket_id, service_type, plate, status, created_at")
    .in("ticket_id", abertos.map((p) => p.id)).neq("status", "cancelado").order("created_at", { ascending: true });
  if (e2) throw new Error(e2.message);
  const porChamado = new Map<string, any>(((termos ?? []) as any[]).map((t) => [t.ticket_id, t]));
  return abertos.map((p) => ({ ...p, servico: porChamado.get(p.id)?.service_type ?? null, placasTermo: porChamado.get(p.id)?.plate ?? null }));
}

/** Empresa do equipamento retirado: Cliente do espelho do GSystem, só com um equipamento e um cadastro certos. */
async function empresaDoEquipamento(itens: ItemRetirado[]): Promise<string | null> {
  for (const { id } of itens) {
    const final = id.replace(/^0+(?=\d)/, "");
    if (!/^[A-Z0-9-]{5,}$/.test(final)) continue;
    const { data } = await db.from("gsystem_equipamentos").select("equipamento, serie, raw").or(`equipamento.like.%${final},serie.like.%${final}`).limit(3);
    if ((data ?? []).length !== 1) continue;
    const cliente = String(data[0].raw?.Cliente ?? "").trim();
    if (!cliente) continue;
    const { data: emps } = await db.from("companies").select("id, name").ilike("name", `${cliente.slice(0, 12).replace(/[%_]/g, "")}%`).limit(50);
    const iguais = ((emps ?? []) as any[]).filter((e) => chaveNome(e.name) === chaveNome(cliente));
    if (iguais.length === 1) return iguais[0].id;
  }
  return null;
}

const soPlaca = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A mesma retirada (placa e IDs) já virou chamado nas últimas 12 h, pelo robô ou pela equipe. */
async function jaRegistrada(placa: string, itens: ItemRetirado[]): Promise<boolean> {
  const { data } = await db.from("service_tickets").select("id, plate, notes")
    .ilike("notes", "%Subtipo: Retirada%").gte("created_at", new Date(Date.now() - 12 * 3_600_000).toISOString()).limit(100);
  return ((data ?? []) as any[]).some((t) => soPlaca(t.plate) === placa && itens.every((i) => String(t.notes ?? "").toUpperCase().includes(i.id)));
}

async function registrar(chat: Chat, aviso: AvisoRetirada, mensagens: string[], o: { messageId?: string | null; semSegundoId?: boolean; tecnico: string | null }): Promise<void> {
  const placa = soPlaca(aviso.placas[0]);
  if (await jaRegistrada(placa, aviso.itens)) { await salvarEstado(chat.id, null); return; }

  const escolha = escolherProtocolo(await protocolosAbertos(), placa);
  if (escolha.tipo === "equipe") {
    await salvarEstado(chat.id, null);
    await notaParaEquipe(chat.id, `Robô: a placa ${placa} tem mais de um protocolo aberto (${escolha.candidatos.map((p) => `#${p.protocol_number}`).join(", ")}). Não registrei a retirada (ID ${textoDosIds(aviso.itens)}): escolham o protocolo e finalizem por aqui.`);
    return;
  }

  const { data: cfg } = await db.from("teste_equipamento_settings").select("*").limit(1).maybeSingle();
  if (!cfg?.is_enabled || !cfg?.target_sector_name) throw new Error("o fluxo de Teste de Equipamento está desligado nas configurações");
  const agora = new Date().toISOString();
  const doUso = escolha.tipo === "usar" ? escolha.protocolo : null;
  const empresa = doUso?.company_id ?? (await empresaDoEquipamento(aviso.itens));
  const comum = {
    attendance_id: chat.id, channel_id: chat.channel_id ?? null, company_id: empresa,
    contact_phone: chat.phone ?? null, contact_name: chat.contact_name ?? null, plate: placa, opened_by: ROBO_USUARIO_ID,
  };

  let protocolo: { id: string; protocol_number: number | string };
  if (doUso) protocolo = doUso;
  else {
    const { data, error } = await db.from("service_tickets").insert({
      ...comum, status: "aberto", category: "Agendamento", tech_stage: "a_resolver", assigned_to: ROBO_USUARIO_ID,
      notes: `Aberto pelo robô: retirada da placa ${placa} avisada pelo técnico, sem protocolo aberto.`,
    }).select("id, protocol_number").single();
    if (error || !data) throw new Error(`não consegui abrir o protocolo: ${error?.message ?? "erro"}`);
    protocolo = data;
  }
  const resultado = escolha.tipo === "usar" ? escolha.resultado : "concluido";
  const outrasPlacas = escolha.tipo === "usar" ? escolha.outrasPlacas : [];

  const { data: teste, error: eTeste } = await db.from("service_tickets").insert({
    ...comum, status: cfg.target_status || "aberto", sector: cfg.target_sector_name, category: cfg.trigger_category_label || "Teste de Equipamento",
    assigned_to: null, tech_protocol_id: protocolo.id, test_result: resultado,
    notes: notasDaRetirada({
      mensagens, tecnico: o.tecnico, protocolo: protocolo.protocol_number, resultado,
      protocoloNovo: !doUso, outrasPlacas, semSegundoId: !!o.semSegundoId,
    }),
  }).select("id, protocol_number").single();
  if (eTeste || !teste) throw new Error(`protocolo #${protocolo.protocol_number}: não consegui abrir o teste: ${eTeste?.message ?? "erro"}`);

  await db.from("ticket_assignments").insert({ ticket_id: teste.id, assigned_by: ROBO_USUARIO_ID, sector_name: cfg.target_sector_name });
  await db.from("ticket_comments").insert({
    ticket_id: teste.id, user_id: ROBO_USUARIO_ID, comment_type: "encaminhamento",
    content: `Retirada registrada pelo robô e encaminhada para o setor "${cfg.target_sector_name}" (fluxo Teste de Equipamento).`,
  });
  if (resultado === "concluido") {
    const { error } = await db.from("service_tickets").update({ status: "finalizado", tech_stage: "concluido", closed_at: agora, closed_by: ROBO_USUARIO_ID }).eq("id", protocolo.id);
    if (error) throw new Error(`teste #${teste.protocol_number} aberto, mas o protocolo #${protocolo.protocol_number} não finalizou: ${error.message}`);
  }
  await db.from("ticket_comments").insert({
    ticket_id: protocolo.id, user_id: ROBO_USUARIO_ID, comment_type: "status_change",
    content: resultado === "concluido"
      ? "Teste de equipamento: serviço concluído — protocolo finalizado (robô, retirada avisada pelo técnico)."
      : `Retirada da placa ${placa} registrada pelo robô (teste parcial). Continua aberto: ${outrasPlacas.join(", ")}.`,
  });

  const pendente = pendenciaDoTecnico(await depoisDaEquipe(chat.id, mensagens));
  await salvarEstado(chat.id, null);
  try {
    await responder(chat, confirmacaoDaRetirada({ placa, itens: aviso.itens, protocolo: protocolo.protocol_number, conversaFinalizada: !pendente }), o.messageId);
  } catch (e) {
    console.error("[retirada-robo] confirmação falhou", chat.id, e);
    await notaParaEquipe(chat.id, `Robô: retirada da placa ${placa} registrada (teste #${teste.protocol_number}, protocolo #${protocolo.protocol_number}), mas a confirmação ao técnico não saiu. A conversa ficou aberta.`);
    return;
  }
  if (pendente) {
    await notaParaEquipe(chat.id, `Robô: retirada da placa ${placa} registrada (teste #${teste.protocol_number}). Deixei a conversa aberta porque o técnico ainda espera resposta: "${pendente.slice(0, 160)}"`);
    return;
  }
  await db.from("zapi_chats").update({ status: "finalizado", assigned_to: null, closed_at: agora, closed_by_user_id: ROBO_USUARIO_ID }).eq("id", chat.id);
}

async function tentar(chat: Chat, aviso: AvisoRetirada, mensagens: string[], o: { messageId?: string | null; semSegundoId?: boolean; tecnico: string | null }): Promise<void> {
  try { await registrar(chat, aviso, mensagens, o); }
  catch (e) {
    console.error("[retirada-robo] falhou", chat.id, e);
    await salvarEstado(chat.id, null).catch(() => undefined);
    await notaParaEquipe(chat.id, `Robô: não consegui registrar a retirada da placa ${aviso.placas[0]} (${e instanceof Error ? e.message : String(e)}). Registrem pela finalização da conversa.`);
  }
}

async function perguntar(chat: Chat, aviso: AvisoRetirada, mensagens: string[], messageId?: string | null): Promise<void> {
  const falta = faltaNaRetirada(aviso);
  if (!falta) return;
  await salvarEstado(chat.id, { aviso, mensagens, falta, em: new Date().toISOString() });
  await responder(chat, perguntaDoQueFalta(aviso, falta), messageId);
}

/**
 * Trata a mensagem do técnico quando ela é um aviso de retirada ou a resposta ao que o robô perguntou.
 * Devolve true quando tratou (o teste de instalação não roda para ela).
 */
export async function processarRetirada(chat: Chat, p: { texto: string; messageId?: string | null; nomeContato?: string | null }): Promise<boolean> {
  const tecnico = chat.contact_name ?? p.nomeContato ?? null;
  const aberto = estadoAberto(chat);
  const novo = lerAvisoRetirada(p.texto);

  if (!novo) {
    if (!aberto) return false;
    if (dizQueNaoTemId(p.texto)) {
      if (aberto.falta === "segundo_id") {
        await naFila(chat.id, () => tentar(chat, aberto.aviso, [...aberto.mensagens, p.texto], { messageId: p.messageId, semSegundoId: true, tecnico }));
        return true;
      }
      if (aberto.falta === "id") {
        await salvarEstado(chat.id, null);
        await notaParaEquipe(chat.id, `Robô: o técnico avisou a retirada da placa ${aberto.aviso.placas[0]}, mas diz que o equipamento está sem ID. Não registrei: confiram qual é e finalizem por aqui.`);
        return true;
      }
    }
    if (!respondeOQueFalta(aberto.aviso, p.texto)) return false;
    const completo = completarRetirada(aberto.aviso, p.texto);
    const mensagens = [...aberto.mensagens, p.texto];
    if (faltaNaRetirada(completo)) await perguntar(chat, completo, mensagens, p.messageId);
    else await naFila(chat.id, () => tentar(chat, completo, mensagens, { messageId: p.messageId, tecnico }));
    return true;
  }

  if (novo.misturado || novo.placas.length > 1) {
    await notaParaEquipe(chat.id, `Robô: a mensagem do técnico traz mais de um serviço ou placa (${novo.placas.join(", ") || "sem placa"}). Não registrei a retirada: finalizem por aqui.`);
    return true;
  }

  let aviso = novo;
  const mensagens = [p.texto];
  if (faltaNaRetirada(aviso)) {
    const desde = new Date(Date.now() - 120_000).toISOString();
    await new Promise((r) => setTimeout(r, ESPERA_ANTES_DE_PERGUNTAR.ms));
    const { data } = await db.from("zapi_messages").select("text, transcricao, from_me, is_whisper, created_at")
      .eq("chat_id", chat.id).eq("from_me", false).gte("created_at", desde).order("created_at", { ascending: true }).limit(30);
    for (const m of (data ?? []) as any[]) {
      const t = String(m.text ?? m.transcricao ?? "");
      if (m.is_whisper || !t || t.trim() === p.texto.trim() || !respondeOQueFalta(aviso, t)) continue;
      aviso = completarRetirada(aviso, t);
      mensagens.push(t);
    }
    if (faltaNaRetirada(aviso)) { await perguntar(chat, aviso, mensagens, p.messageId); return true; }
  }
  await naFila(chat.id, () => tentar(chat, aviso, mensagens, { messageId: p.messageId, tecnico }));
  return true;
}
