// Central de Agendamento: conversas da Online no setor Agendamento + todas as do Seu Instalador.
// Regras puras em central-agendamento.ts; envio de mensagem usa o sendText de sempre, que
// responde pelo mesmo número (canal) em que a conversa chegou.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  SETOR_SEU_INSTALADOR,
  empresaDoCanal,
  entraNaCentral,
  placasNoTexto,
  situacaoDaConversa,
  variantesTelefone,
  type ConversaCentral,
  type EmpresaCanal,
} from "./central-agendamento";
import { callApi, resolveUserName } from "./seu-instalador-api.server";

async function exigirAcesso(context: any) {
  const { data, error } = await context.supabase.rpc("central_agendamento_allowed");
  if (error) throw new Error(`Central de Agendamento ainda não está pronta no banco (${error.message}).`);
  if (data !== true) throw new Error("Você não tem acesso à Central de Agendamento.");
}

interface CanalInfo {
  id: string;
  name: string;
  empresa: EmpresaCanal;
}

async function canaisAtivos(): Promise<CanalInfo[]> {
  const { data, error } = await supabaseAdmin
    .from("channels")
    .select("id, name, empresa, is_active")
    .eq("is_active", true);
  if (error) throw new Error(error.message);
  return ((data as any[]) || []).map((c) => ({ id: c.id, name: c.name, empresa: empresaDoCanal(c.empresa) }));
}

/** Conversa pertence à Central? (usada antes de qualquer ação sobre ela) */
async function conversaDaCentral(chatId: string) {
  const { data: chat } = await supabaseAdmin
    .from("zapi_chats")
    .select("id, channel_id, sector_name, status, assigned_to, phone, contact_name")
    .eq("id", chatId)
    .maybeSingle();
  if (!chat) throw new Error("Conversa não encontrada.");
  const { data: canal } = await supabaseAdmin.from("channels").select("empresa").eq("id", chat.channel_id).maybeSingle();
  const empresa = empresaDoCanal((canal as any)?.empresa);
  if (!entraNaCentral(empresa, chat.sector_name)) throw new Error("Esta conversa não está na Central de Agendamento.");
  return { chat, empresa };
}

export const listarCentralAgendamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ finalizadasDias: z.number().int().min(0).max(30).default(0) }).parse)
  .handler(async ({ data, context }) => {
    await exigirAcesso(context);
    const canais = await canaisAtivos();
    const porId = new Map(canais.map((c) => [c.id, c]));
    const online = canais.filter((c) => c.empresa === "online").map((c) => c.id);
    const seu = canais.filter((c) => c.empresa === "seu_instalador").map((c) => c.id);

    const filtros: string[] = [];
    if (seu.length) filtros.push(`channel_id.in.(${seu.join(",")})`);
    if (online.length) filtros.push(`and(channel_id.in.(${online.join(",")}),sector_name.ilike.agendamento*)`);
    if (!filtros.length) return { conversas: [] as ConversaCentral[], semCanalSeuInstalador: true };

    const colunas =
      "id, channel_id, phone, contact_name, contact_avatar, status, sector_name, assigned_to, last_message_at, last_message_preview, last_message_from_me, unread_count, closed_at";
    const abertas = supabaseAdmin
      .from("zapi_chats")
      .select(colunas)
      .or(filtros.join(","))
      .not("status", "in", "(finalizado,aguardando_retorno)")
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(400);
    const desde = new Date(Date.now() - data.finalizadasDias * 86_400_000).toISOString();
    const finalizadas =
      data.finalizadasDias > 0
        ? supabaseAdmin
            .from("zapi_chats")
            .select(colunas)
            .or(filtros.join(","))
            .in("status", ["finalizado", "aguardando_retorno"])
            .gte("last_message_at", desde)
            .order("last_message_at", { ascending: false, nullsFirst: false })
            .limit(300)
        : null;
    const [r1, r2] = await Promise.all([abertas, finalizadas]);
    if (r1.error) throw new Error(r1.error.message);
    const linhas = [...((r1.data as any[]) || []), ...(((r2 as any)?.data as any[]) || [])].filter((r) =>
      entraNaCentral(porId.get(r.channel_id)?.empresa ?? "online", r.sector_name),
    );

    const ids = linhas.map((r) => r.id);
    const responsaveis = [...new Set(linhas.map((r) => r.assigned_to).filter(Boolean))];
    const telefones = [...new Set(linhas.flatMap((r) => variantesTelefone(r.phone)))];
    const [perfis, fichas, fones] = await Promise.all([
      responsaveis.length
        ? supabaseAdmin.from("profiles").select("user_id, name").in("user_id", responsaveis)
        : Promise.resolve({ data: [] as any[] }),
      ids.length
        ? supabaseAdmin.from("bot_agendamentos" as any).select("chat_id, placas").in("chat_id", ids)
        : Promise.resolve({ data: [] as any[] }),
      telefones.length
        ? supabaseAdmin.from("company_phones").select("phone_number, companies(name)").in("phone_number", telefones.slice(0, 900))
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const nomes = new Map<string, string>(((perfis as any).data || []).map((p: any) => [p.user_id as string, p.name as string]));
    const placasPorChat = new Map<string, Set<string>>();
    for (const f of ((fichas as any).data || []) as any[]) {
      const s = placasPorChat.get(f.chat_id) ?? new Set<string>();
      for (const p of f.placas || []) s.add(String(p).replace(/[^a-z0-9]/gi, "").toUpperCase());
      placasPorChat.set(f.chat_id, s);
    }
    const empresaPorFone = new Map<string, string>();
    for (const f of ((fones as any).data || []) as any[]) {
      if (f.companies?.name) empresaPorFone.set(f.phone_number, f.companies.name);
    }

    const conversas: ConversaCentral[] = linhas.map((r) => {
      const canal = porId.get(r.channel_id);
      const placas = new Set(placasPorChat.get(r.id) ?? []);
      for (const p of placasNoTexto(r.contact_name)) placas.add(p);
      for (const p of placasNoTexto(r.last_message_preview)) placas.add(p);
      const empresaCliente = variantesTelefone(r.phone).map((v) => empresaPorFone.get(v)).find(Boolean) ?? null;
      return {
        id: r.id,
        canalId: r.channel_id,
        canalNome: canal?.name ?? "",
        empresa: canal?.empresa ?? "online",
        contato: r.contact_name || r.phone,
        telefone: r.phone,
        avatar: r.contact_avatar,
        status: r.status,
        situacao: situacaoDaConversa(r.status, r.assigned_to),
        setor: r.sector_name,
        responsavelId: r.assigned_to,
        responsavelNome: r.assigned_to ? nomes.get(r.assigned_to) ?? null : null,
        ultimaMensagem: r.last_message_preview,
        ultimaEm: r.last_message_at,
        ultimaDeMim: r.last_message_from_me === true,
        naoLidas: r.unread_count || 0,
        placas: [...placas],
        empresaCliente,
      };
    });
    return { conversas, semCanalSeuInstalador: seu.length === 0 };
  });

/** Conversas cujas mensagens têm o termo (placa, nome, telefone citado na conversa). */
export const buscarMensagensCentral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({ termo: z.string().trim().min(3).max(60), chatIds: z.array(z.string().uuid()).max(700) }).parse,
  )
  .handler(async ({ data, context }) => {
    await exigirAcesso(context);
    if (!data.chatIds.length) return { ids: [] as string[] };
    const termo = data.termo.replace(/[%_,()]/g, " ").trim();
    // Placa digitada com ou sem hífen: procura as duas formas.
    const semHifen = termo.replace(/[\s-]/g, "");
    const formas = [...new Set([termo, semHifen, /^[a-z]{3}\d/i.test(semHifen) ? `${semHifen.slice(0, 3)}-${semHifen.slice(3)}` : ""])].filter(
      (f) => f.length >= 3,
    );
    const { data: rows, error } = await supabaseAdmin
      .from("zapi_messages")
      .select("chat_id")
      .in("chat_id", data.chatIds)
      .or(formas.map((f) => `text.ilike.%${f}%`).join(","))
      .limit(500);
    if (error) throw new Error(error.message);
    return { ids: [...new Set(((rows as any[]) || []).map((r) => r.chat_id as string))] };
  });

export const assumirConversaCentral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ chatId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    await exigirAcesso(context);
    const { chat, empresa } = await conversaDaCentral(data.chatId);
    const { error } = await supabaseAdmin
      .from("zapi_chats")
      .update({
        assigned_to: context.userId,
        status: "em_atendimento",
        // Conversa do Seu Instalador nunca vai para um setor da Online.
        ...(empresa === "seu_instalador" && !chat.sector_name ? { sector_name: SETOR_SEU_INSTALADOR } : {}),
      } as any)
      .eq("id", data.chatId);
    if (error) throw new Error(error.message);
    try {
      await supabaseAdmin.from("attendance_event_logs").insert({
        event_type: "central_agendamento_assumiu",
        chat_id: data.chatId,
        message: "Conversa assumida pela Central de Agendamento.",
        metadata: { user_id: context.userId, anterior: chat.assigned_to, empresa } as any,
      } as any);
    } catch {
      /* registro é opcional */
    }
    return { ok: true };
  });

export const marcarLidaCentral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ chatId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    await exigirAcesso(context);
    await conversaDaCentral(data.chatId);
    await supabaseAdmin.from("zapi_chats").update({ unread_count: 0 }).eq("id", data.chatId).gt("unread_count", 0);
    return { ok: true };
  });

/** Finalizar só vale para conversa do Seu Instalador; as da Online finalizam pelo Chat (com o fluxo de chamados). */
export const finalizarConversaSeuInstalador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ chatId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    await exigirAcesso(context);
    const { chat, empresa } = await conversaDaCentral(data.chatId);
    if (empresa !== "seu_instalador") throw new Error("Conversa da Online: finalize pelo Chat.");
    const { error } = await supabaseAdmin
      .from("zapi_chats")
      .update({ status: "finalizado", assigned_to: null, unread_count: 0 } as any)
      .eq("id", data.chatId);
    if (error) throw new Error(error.message);
    try {
      const { writeAuditLog } = await import("@/lib/audit.server");
      const { data: prof } = await supabaseAdmin.from("profiles").select("name").eq("user_id", context.userId).maybeSingle();
      await writeAuditLog({
        user_id: context.userId,
        user_name: prof?.name ?? null,
        event_category: "central_atendimento",
        event_type: "chat.finalizado",
        target_type: "chat",
        target_id: data.chatId,
        target_label: chat.contact_name || chat.phone,
        metadata: { channel_id: chat.channel_id, empresa, previous_assigned_to: chat.assigned_to, origem: "central_agendamento" },
      });
    } catch (err) {
      console.error("[central-agendamento] auditoria falhou", err);
    }
    return { ok: true };
  });

/** Painel lateral: empresa do cliente no Gestão, ficha do robô e agendamentos/OS no Seu Instalador. */
export const painelClienteCentral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ chatId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    await exigirAcesso(context);
    const { chat } = await conversaDaCentral(data.chatId);
    const variantes = variantesTelefone(chat.phone);

    let empresa: any = null;
    if (variantes.length) {
      const { data: links } = await supabaseAdmin
        .from("company_phones")
        .select("company_id")
        .in("phone_number", variantes)
        .limit(1);
      const companyId = (links as any[])?.[0]?.company_id;
      if (companyId) {
        const { data: c } = await supabaseAdmin
          .from("companies")
          .select("id, name, cnpj, phone, emails, plan_tier, notes, instructions")
          .eq("id", companyId)
          .maybeSingle();
        empresa = c;
      }
    }

    const { data: fichas } = await supabaseAdmin
      .from("bot_agendamentos" as any)
      .select("id, servico, endereco, opcoes, placas, contato_nome, contato_telefone, taxa_valor, status, criado_em, resumo")
      .eq("chat_id", data.chatId)
      .order("criado_em", { ascending: false })
      .limit(5);

    // Seu Instalador: cliente pelo telefone (ou pelo nome da empresa) e o histórico de OS dele.
    const seuInstalador: { clientes: any; historico: any; erro: string | null } = { clientes: null, historico: null, erro: null };
    try {
      const userName = await resolveUserName(context);
      const local = variantes.find((v) => v.length === 11 || v.length === 10) || "";
      const termos = [local, empresa?.name, chat.contact_name].filter((t): t is string => !!t && t.trim().length >= 3);
      for (const termo of termos) {
        const r = await callApi<any>({ path: "/clients", query: { search: termo }, userName });
        const lista = Array.isArray(r) ? r : r?.data ?? r?.items ?? r?.clients ?? [];
        if (Array.isArray(lista) && lista.length) {
          seuInstalador.clientes = lista.slice(0, 5);
          break;
        }
      }
      const primeiro = seuInstalador.clientes?.[0];
      const clienteId = primeiro?.id ?? primeiro?.clientId ?? primeiro?.uuid;
      if (clienteId) {
        seuInstalador.historico = await callApi<any>({
          path: `/clients/${encodeURIComponent(String(clienteId))}/history`,
          query: { page: 1, pageSize: 10 },
          userName,
        });
      }
    } catch (e: any) {
      seuInstalador.erro = String(e?.message || e);
    }

    return {
      conversa: { id: chat.id, telefone: chat.phone, contato: chat.contact_name },
      empresa,
      fichas: (fichas as any[]) || [],
      seuInstalador,
    };
  });
