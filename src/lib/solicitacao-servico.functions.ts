// Solicitação de serviço técnico pela conversa (menu Ações): checklist interno → observação do chamado,
// termo de aceite enviado sozinho ao contato responsável e sussurro do checklist; a conversa fica com quem
// abriu até a resposta. Aceite → chamado e conversa vão para o Agendamento (conversa aberta) com mensagem
// ao cliente; recusa → aviso a quem abriu. Regras puras em ./solicitacao-servico.ts.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizarItens, servicoUsaLaboratorio } from "./laboratorio-itens";
import { NOMES_SOLICITACAO, normalizarPlacas, todasPlacas, coordenadasDoTexto, linkDeMapa, linkGoogleMaps, textoChecklist, validarSolicitacao, type DadosSolicitacao, type TipoSolicitacao } from "./solicitacao-servico";

export const SETOR_AGENDAMENTO = "Agendamento";
export const MENSAGEM_ACEITE = "Só um momento, por favor, que estamos montando sua programação e já te retorno.";

const dadosSchema = z.object({
  endereco: z.string().max(500).default(""),
  contatoNome: z.string().max(200).default(""),
  contatoTelefone: z.string().max(40).default(""),
  placa: z.string().max(300).default(""),
  placasExtras: z.array(z.string().max(12)).max(30).optional(),
  servicoSiId: z.string().max(60).optional(),
  servicoSiNome: z.string().max(200).optional(),
  equipamentosPadrao: z.array(z.string().max(1200)).max(40).optional(),
  equipamentoId: z.string().max(100).optional(),
  localOcultacao: z.string().max(300).optional(),
  localizacao: z.string().max(500).optional(),
  itensLaboratorio: z.array(z.object({
    itemId: z.string().uuid().nullable(),
    itemName: z.string().trim().min(1).max(200),
    quantity: z.number().int().min(1).max(99),
  })).max(20).optional(),
  retornoPrevisto: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dataLiberacao: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  procedimentos: z.array(z.object({
    item: z.string().max(100),
    situacao: z.enum(["feito", "nao_foi_possivel", ""]),
    motivo: z.string().max(500).optional(),
  })).max(10).optional(),
  tentativaRecuperacao: z.string().max(300).optional(),
});


async function sussurro(admin: any, chatId: string | null, texto: string, userId: string | null) {
  if (!chatId) return;
  await admin.from("zapi_messages").insert({
    chat_id: chatId, from_me: true, is_whisper: true, whisper_author: userId, sent_by_user_id: userId, text: texto, status: "sent",
  });
}

async function usuariosDoSetor(admin: any, nome: string): Promise<string[]> {
  const { data: setores } = await admin.from("sectors").select("id").ilike("name", nome);
  const ids = (setores ?? []).map((s: any) => s.id);
  if (!ids.length) return [];
  const { data } = await admin.from("user_sector_assignments").select("user_id").in("sector_id", ids);
  const todos = [...new Set((data ?? []).map((r: any) => r.user_id).filter(Boolean))] as string[];
  if (!todos.length) return [];
  const { data: ativos } = await admin.from("profiles").select("user_id").in("user_id", todos).eq("is_active", true);
  return (ativos ?? []).map((p: any) => p.user_id);
}

/** Registra o checklist, envia o termo e passa o chamado e a conversa para o Agendamento. */
export const registrarSolicitacaoServico = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    chatId: z.string().uuid(),
    channelId: z.string().uuid().nullable().optional(),
    companyId: z.string().uuid().nullable().optional(),
    clientName: z.string().max(200).default(""),
    contactPhone: z.string().max(40).default(""),
    contactName: z.string().max(200).default(""),
    tipo: z.enum(["instalacao", "manutencao", "retirada"]),
    /** Termo escolhido no menu (Configurações › CRM › Termos); vazio = o padrão do tipo. */
    termType: z.string().max(40).optional(),
    dados: dadosSchema,
  }).parse)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const sb = context.supabase as any;
    const tipo = data.tipo as TipoSolicitacao;
    const dados = normalizarPlacas(data.dados as DadosSolicitacao);
    const faltam = validarSolicitacao(tipo, dados);
    if (faltam.length) throw new Error(`Preencha: ${faltam.join(", ")}.`);
    const nomeServico = NOMES_SOLICITACAO[tipo];

    // Termo padrão do tipo de serviço (Configurações › CRM › Termos de serviço técnico).
    const { data: tipos } = await admin.from("technical_term_types").select("key, is_active, default_service_type");
    const { defaultTermFor } = await import("./technical-terms");
    let termType = defaultTermFor(tipo, tipos ?? []) || ((tipos ?? []).find((t: any) => t.key === tipo && t.is_active)?.key ?? "");
    if (data.termType) {
      if (!(tipos ?? []).some((t: any) => t.key === data.termType && t.is_active)) throw new Error("Este termo não existe ou está inativo.");
      termType = data.termType;
    }
    if (!termType) throw new Error(`Não há termo de ${nomeServico} ativo. Cadastre em Configurações › CRM › Termos de serviço técnico.`);

    // Chamado aberto da conversa (fora o de teste de equipamento) ou um novo.
    const { data: abertos } = await sb.from("service_tickets").select("id, sector, notes, plate, protocol_number, category")
      .eq("attendance_id", data.chatId).neq("status", "finalizado").order("created_at", { ascending: false }).limit(10);
    // Usa um chamado aberto da conversa que ainda não tenha termo em andamento. Se todos já têm
    // (ex.: outro agendamento para outra placa do mesmo cliente), abre um protocolo novo.
    const candidatos = (abertos ?? []).filter((t: any) => !/teste de equipamento/i.test(String(t.category ?? "")));
    let ticket: any = null;
    const comTermo: number[] = [];
    if (candidatos.length) {
      const { data: ativos } = await admin.from("technical_service_terms").select("ticket_id")
        .in("ticket_id", candidatos.map((t: any) => t.id)).in("status", ["pendente", "aceito", "enviada"]);
      const ocupados = new Set((ativos ?? []).map((a: any) => a.ticket_id));
      ticket = candidatos.find((t: any) => !ocupados.has(t.id)) ?? null;
      for (const t of candidatos) if (ocupados.has(t.id)) comTermo.push(t.protocol_number);
    }
    if (!ticket) {
      const { data: novo, error } = await sb.from("service_tickets").insert({
        attendance_id: data.chatId, channel_id: data.channelId || null, company_id: data.companyId || null,
        contact_phone: data.contactPhone || null, contact_name: data.contactName || null, plate: dados.placa,
        category: nomeServico, status: "aberto", opened_by: context.userId,
      }).select("id, sector, notes, plate, protocol_number, category").single();
      if (error || !novo) throw new Error(error?.message || "Não foi possível abrir o chamado.");
      ticket = novo;
    }
    const setorOrigem = String(ticket.sector || "").trim() || "Atendimento";
    const texto = textoChecklist(tipo, dados);

    const { criarTermoTecnicoCore } = await import("./technical-terms.functions");
    const termo = await criarTermoTecnicoCore(context, {
      serviceType: tipo, termType, ticketId: ticket.id, companyId: data.companyId || null,
      clientName: data.clientName, plate: todasPlacas(dados).join(", "), equipmentId: dados.equipamentoId ?? "",
      address: dados.endereco, responsibleName: dados.contatoNome, responsiblePhone: dados.contatoTelefone,
      responsibleEmail: "", description: "", checklist: [], sendWhatsapp: true, sendEmail: false,
    } as any, { checklistInterno: true });

    await admin.from("service_tickets").update({
      notes: [String(ticket.notes ?? "").trim(), texto].filter(Boolean).join("\n\n"),
      plate: ticket.plate || dados.placa,
    }).eq("id", ticket.id);
    await admin.from("ticket_comments").insert({ ticket_id: ticket.id, user_id: context.userId, comment_type: "comentario", content: texto });
    // Pedido ao Laboratório: itens pendentes no chamado (aparece também na fila do Laboratório) e retorno previsto da retirada.
    // Só instalação e manutenção passam pelo Laboratório (retirada/desinstalação não).
    const itensLab = servicoUsaLaboratorio(tipo) ? normalizarItens(dados.itensLaboratorio ?? []) : [];
    if (itensLab.length) {
      const { error: ie } = await admin.from("ticket_liberacao_items").insert(
        itensLab.map((i) => ({ ticket_id: ticket.id, item_id: i.itemId, item_name: i.itemName, quantity: i.quantity, status: "pendente" })),
      );
      if (ie) console.error("[solicitacao] itens do laboratório:", ie.message);
      // Data em que o Laboratório deve liberar: ordena a fila e a urgência do Laboratório.
      if (dados.dataLiberacao) {
        await admin.from("service_tickets").update({ liberacao_date: dados.dataLiberacao }).eq("id", ticket.id);
        await admin.from("ticket_comments").insert({ ticket_id: ticket.id, user_id: context.userId, comment_type: "status_change",
          content: `Data de liberação no Laboratório: ${dados.dataLiberacao.split("-").reverse().join("/")} (informada na solicitação de serviço).` });
      }
    }
    if (tipo === "retirada" && dados.retornoPrevisto) await admin.from("service_tickets").update({ retorno_previsto: dados.retornoPrevisto }).eq("id", ticket.id);
    await admin.from("solicitacoes_servico").insert({
      chat_id: data.chatId, ticket_id: ticket.id, term_id: termo.id, tipo, dados, setor_origem: setorOrigem, criado_por: context.userId,
    });

    const { data: prof } = await admin.from("profiles").select("name").eq("user_id", context.userId).maybeSingle();
    const enviado = termo.sent.length ? `Termo enviado por ${termo.sent.join(" e ")} para ${dados.contatoNome}.` : `Termo criado, mas não foi enviado${Object.values(termo.errors ?? {}).length ? `: ${Object.values(termo.errors).join("; ")}` : ""}.`;
    await sussurro(admin, data.chatId, [
      `📋 Solicitação de ${nomeServico} — protocolo #${String(ticket.protocol_number ?? "").padStart(5, "0")} (por ${prof?.name ?? "equipe"})`,
      ...(comTermo.length ? [`Protocolo novo: ${comTermo.map((n) => `#${String(n ?? "").padStart(5, "0")}`).join(", ")} já tem termo em andamento e continua aberto.`] : []),
      texto, "", enviado, "Aguardando o aceite do cliente. No aceite, a conversa e o chamado vão sozinhos para o setor Agendamento.",
    ].join("\n"), context.userId);

    return { ok: true, protocolo: ticket.protocol_number as number, termoId: termo.id, enviado: termo.sent, erros: termo.errors };
  });

/**
 * Situação da última solicitação da conversa (menu Ações) e dados para a solicitação ao Seu Instalador.
 * Também aceita o termo (`termId`), para o "Encaminhar ao Seu Instalador" do termo/chamado vir com o que o
 * atendente preencheu na solicitação.
 */
export const situacaoServicoDaConversa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ chatId: z.string().uuid().optional(), termId: z.string().uuid().optional() })
    .refine((x) => x.chatId || x.termId, "Informe a conversa ou o termo.").parse)
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    let q = sb.from("solicitacoes_servico").select("id, tipo, dados, ticket_id, term_id, criado_em");
    q = data.termId ? q.eq("term_id", data.termId) : q.eq("chat_id", data.chatId);
    const { data: sol } = await q.order("criado_em", { ascending: false }).limit(1).maybeSingle();
    if (!sol) return null;
    const [{ data: termo }, { data: ticket }] = await Promise.all([
      sb.from("technical_service_terms").select("id, status, client_name, plate, address, responsible_name, responsible_phone, responder_note").eq("id", sol.term_id).maybeSingle(),
      sb.from("service_tickets").select("id, protocol_number, status").eq("id", sol.ticket_id).maybeSingle(),
    ]);
    const { protocolPrefix } = await import("./technical-service-cycle");
    const protocolo = ticket?.protocol_number != null ? String(ticket.protocol_number).padStart(5, "0") : null;
    return {
      tipo: sol.tipo as TipoSolicitacao,
      termoStatus: (termo?.status ?? null) as string | null,
      motivoRecusa: termo?.responder_note ?? null,
      protocolo,
      chamadoAberto: ticket?.status !== "finalizado",
      // Tudo o que o atendente preencheu na solicitação (antes do termo) já vem no envio ao Seu Instalador.
      prefill: termo ? {
        id: termo.id,
        clientName: termo.client_name,
        plate: todasPlacas(sol.dados as DadosSolicitacao).join(", ") || termo.plate,
        address: String((sol.dados as any)?.endereco ?? "").trim() || termo.address,
        contactName: String((sol.dados as any)?.contatoNome ?? "").trim() || termo.responsible_name,
        contactPhone: String((sol.dados as any)?.contatoTelefone ?? "").trim() || termo.responsible_phone,
        contactEmail: null,
        servico: String((sol.dados as any)?.servicoSiNome ?? "").trim() || (sol.tipo as string),
        servicoSiId: (sol.dados as any)?.servicoSiId ?? null,
        clienteSi: null,
        description: `${protocolPrefix({ protocol: protocolo, clientName: termo.client_name })}\n${textoChecklist(sol.tipo, sol.dados)}`,
      } : null,
    };
  });

/**
 * Depois da resposta do cliente ao termo: aviso na conversa e roteamento. Devolve true quando o termo é
 * de uma solicitação feita pela conversa (aí o aviso genérico ao criador do termo não é necessário).
 */
/**
 * Operador do setor para receber a conversa: quem está online (o menos ocupado). Ninguém online: fica na fila
 * do setor, sem atendente, para quem entrar primeiro (não vai para quem está offline).
 */
async function escolherOperadorDoSetor(admin: any, setor: string): Promise<{ id: string | null; online: boolean }> {
  try {
    const { data: online } = await admin.rpc("pick_least_loaded_agent", { _sector: setor });
    return { id: (online as string | null) || null, online: !!online };
  } catch (e) {
    console.warn("[solicitacao] escolher operador falhou:", (e as Error)?.message ?? e);
    return { id: null, online: false };
  }
}

async function nomeDoUsuario(admin: any, userId: string): Promise<string | null> {
  const { data } = await admin.from("profiles").select("name").eq("user_id", userId).maybeSingle();
  return (data?.name as string | null) || null;
}

export async function aposRespostaDoTermo(admin: any, termoId: string, decisao: "accept" | "reject", resumo: string): Promise<boolean> {
  const { data: sol } = await admin.from("solicitacoes_servico").select("id, chat_id, ticket_id, tipo, setor_origem, criado_por")
    .eq("term_id", termoId).maybeSingle();
  if (!sol) return false;
  const { data: chat } = sol.chat_id ? await admin.from("zapi_chats").select("id, channel_id, contact_name, phone, status").eq("id", sol.chat_id).maybeSingle() : { data: null };
  const meta = { chat_id: sol.chat_id, channel_id: chat?.channel_id ?? null, ticket_id: sol.ticket_id, technical_term_id: termoId };
  const nome = NOMES_SOLICITACAO[sol.tipo as TipoSolicitacao] ?? "serviço";
  if (decisao === "accept") {
    // Conversa e chamado vão para o Agendamento e para um operador do setor que esteja online
    // (o menos ocupado, igual à distribuição das conversas novas). Ninguém online: o menos ocupado do setor.
    const operador = await escolherOperadorDoSetor(admin, SETOR_AGENDAMENTO);
    await admin.from("service_tickets").update({ sector: SETOR_AGENDAMENTO, assigned_to: operador.id }).eq("id", sol.ticket_id);
    if (chat) {
      const upd: Record<string, unknown> = { sector_name: SETOR_AGENDAMENTO, assigned_to: operador.id };
      upd.status = operador.id ? "em_atendimento" : "aguardando";
      await admin.from("zapi_chats").update(upd).eq("id", chat.id);
    }
    const nomeOperador = operador.id ? await nomeDoUsuario(admin, operador.id) : null;
    const destinoTxt = operador.id
      ? `Conversa transferida para o setor Agendamento, com ${nomeOperador ?? "um operador"}.`
      : "Conversa transferida para a fila do setor Agendamento (ninguém do setor estava online; fica para quem entrar primeiro).";
    await sussurro(admin, sol.chat_id, `✅ Termo de ${nome} ACEITO.\n${resumo}\n${destinoTxt} Ao finalizar a conversa, o Gestão oferece o envio da solicitação ao Seu Instalador.`, null);
    // Mensagem ao cliente.
    if (chat?.channel_id && chat?.phone) {
      try {
        const { loadZapiChannel, zapiSendText } = await import("./zapi.server");
        const creds = await loadZapiChannel(admin, chat.channel_id);
        const res: any = await zapiSendText(creds, chat.phone, MENSAGEM_ACEITE);
        await admin.from("zapi_messages").insert({
          chat_id: chat.id, zapi_message_id: res?.messageId || res?.id || null, from_me: true, text: MENSAGEM_ACEITE, status: "sent",
        });
      } catch (e) {
        console.warn("[solicitacao] mensagem de aceite ao cliente falhou:", (e as Error)?.message ?? e);
        await sussurro(admin, sol.chat_id, "⚠️ Não consegui mandar ao cliente a mensagem de que a programação está sendo montada. Mande pela conversa.", null);
      }
    }
    const destinos = await usuariosDoSetor(admin, SETOR_AGENDAMENTO);
    if (destinos.length) {
      await admin.from("notifications").insert(destinos.map((user_id) => ({
        user_id, type: "technical_term", title: `✅ Termo de ${nome} aceito${chat?.contact_name ? `: ${chat.contact_name}` : ""}`,
        message: `${resumo}\n${nomeOperador ? `Conversa com ${nomeOperador}. ` : ""}Já pode enviar a solicitação ao Seu Instalador.`, show_as_popup: true, metadata: meta,
      })));
    }
  } else {
    const setor = sol.setor_origem || "Atendimento";
    await admin.from("service_tickets").update({ sector: setor, assigned_to: sol.criado_por }).eq("id", sol.ticket_id);
    if (sol.chat_id) await admin.from("zapi_chats").update({ sector_name: setor, assigned_to: sol.criado_por }).eq("id", sol.chat_id);
    await sussurro(admin, sol.chat_id, `❌ Termo de ${nome} RECUSADO.\n${resumo}\nO chamado e a conversa voltaram para quem abriu a solicitação.`, null);
    if (sol.criado_por) {
      await admin.from("notifications").insert({
        user_id: sol.criado_por, type: "technical_term", title: `❌ Termo de ${nome} recusado${chat?.contact_name ? `: ${chat.contact_name}` : ""}`,
        message: `${resumo}\nO chamado voltou para você.`, show_as_popup: true, metadata: meta,
      });
    }
  }
  return true;
}


const UA = { "User-Agent": "GestaoOnline/1.0 (solicitacao-servico)", "Accept-Language": "pt-BR" };

/** Abre um link curto de mapa (só hosts de mapa conhecidos) e devolve o endereço final, sem baixar a página. */
async function abrirLinkCurto(link: string): Promise<string> {
  let atual = link;
  for (let i = 0; i < 4; i++) {
    const res = await fetch(atual, { method: "GET", redirect: "manual", headers: UA, signal: AbortSignal.timeout(6000) });
    const prox = res.headers.get("location");
    if (!prox || res.status < 300 || res.status >= 400) break;
    const url = new URL(prox, atual).toString();
    if (!linkDeMapa(url)) return url; // saiu dos hosts de mapa: usa só o texto do endereço
    atual = url;
  }
  return atual;
}

async function reverso(p: { lat: number; lng: number }): Promise<string | null> {
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("lat", String(p.lat));
  url.searchParams.set("lon", String(p.lng));
  url.searchParams.set("format", "json");
  url.searchParams.set("zoom", "18");
  url.searchParams.set("addressdetails", "1");
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  const j: any = res.ok ? await res.json() : null;
  const a = j?.address ?? {};
  const rua = [a.road, a.house_number].filter(Boolean).join(", ");
  const cidade = a.city || a.town || a.village || a.municipality || "";
  const partes = [rua, a.suburb || a.neighbourhood, cidade && a.state ? `${cidade} - ${a.state}` : cidade || a.state, a.postcode].filter(Boolean);
  return partes.length ? partes.join(", ") : (j?.display_name ? String(j.display_name) : null);
}

/**
 * Valida o endereço do serviço: com link de localização (ou coordenadas), acha o endereço do ponto; só com o
 * endereço, procura no mapa. Devolve o endereço como o mapa entende e o link do Google Maps do ponto.
 */
export const validarEnderecoServico = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ endereco: z.string().max(500).default(""), localizacao: z.string().max(500).default("") }).parse)
  .handler(async ({ data }) => {
    try {
      const fonte = data.localizacao.trim() || (linkDeMapa(data.endereco) || coordenadasDoTexto(data.endereco) ? data.endereco.trim() : "");
      if (fonte) {
        let ponto = coordenadasDoTexto(fonte);
        if (!ponto) {
          const link = linkDeMapa(fonte);
          if (link) ponto = coordenadasDoTexto(await abrirLinkCurto(link));
        }
        if (!ponto) return { ok: false as const, erro: "Não consegui ler a localização desse link. Abra o link no navegador e copie o endereço completo da barra (com as coordenadas)." };
        const endereco = await reverso(ponto);
        return { ok: true as const, endereco: endereco ?? data.endereco, lat: ponto.lat, lng: ponto.lng, link: linkGoogleMaps(ponto), pelaLocalizacao: true };
      }
      const texto = data.endereco.trim();
      if (texto.length < 8) return { ok: false as const, erro: "Digite o endereço completo (rua, número, bairro e cidade) ou cole o link da localização." };
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.searchParams.set("q", texto);
      url.searchParams.set("format", "json");
      url.searchParams.set("limit", "1");
      url.searchParams.set("countrycodes", "br");
      url.searchParams.set("addressdetails", "1");
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
      const j: any = res.ok ? await res.json() : [];
      const p = Array.isArray(j) ? j[0] : null;
      if (!p) return { ok: false as const, erro: "Endereço não encontrado no mapa. Confira rua, número, bairro e cidade, ou cole o link da localização." };
      const ponto = { lat: Number(p.lat), lng: Number(p.lon) };
      return { ok: true as const, endereco: String(p.display_name ?? texto), lat: ponto.lat, lng: ponto.lng, link: linkGoogleMaps(ponto), pelaLocalizacao: false };
    } catch (e: any) {
      return { ok: false as const, erro: `Não consegui validar agora (${e?.message ?? "erro"}). Tente de novo.` };
    }
  });
