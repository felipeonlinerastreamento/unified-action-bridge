import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { destinatariosPorNotificacao } from "@/lib/contato-notificacoes";

async function assertReconnect(supabase: any) {
  const { data, error } = await supabase.rpc("reconnect_allowed");
  if (error || data !== true) throw new Error("Você não tem acesso ao Reconnect.");
}

/**
 * Envia a notificação de placas sem comunicação para um cliente do Reconnect,
 * pelo canal de WhatsApp da Central e pela caixa de e-mail já cadastrada no Gestão Online.
 * Depois do WhatsApp, manda a mensagem de encerramento (se houver modelo marcado).
 * Registra em rc_notification_logs e soma +1 notificação nas placas da sessão.
 */
export const enviarNotificacaoReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      clientId: z.string().min(1).max(64),
      plates: z.array(z.string().trim().min(1).max(60)).min(1).max(500),
      templateId: z.string().uuid(),
      channels: z.array(z.enum(["whatsapp", "email"])).min(1).max(2),
      batchId: z.string().max(64).optional(),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertReconnect(supabase);
    const { enviarNotificacaoCore } = await import("./reconnect-envio.server");
    return enviarNotificacaoCore(supabase, { ...data, userId });
  });

/**
 * Envio em massa em lotes: grava cada cliente na fila do servidor com o horário sorteado (pausa de alguns
 * segundos entre mensagens e de minutos entre lotes) e começa a mandar. Segue mesmo com a tela fechada.
 * Cliente que já está na fila de outro envio é pulado.
 */
export const agendarEnvioReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      itens: z.array(z.object({
        clientId: z.string().min(1).max(64),
        clientName: z.string().max(300),
        plates: z.array(z.string().trim().min(1).max(60)).min(1).max(500),
        channels: z.array(z.enum(["whatsapp", "email"])).min(1).max(2),
      })).min(1).max(2000),
      templateId: z.string().uuid(),
      batchId: z.string().max(64),
      ritmo: z.object({ porLote: z.number(), loteMin: z.number(), loteMax: z.number(), msgMin: z.number(), msgMax: z.number() }),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertReconnect(supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { agendaEmLotes, ritmoValido } = await import("./reconnect");
    const db = supabaseAdmin as any;
    const [{ data: prof }, { data: naFila }] = await Promise.all([
      supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle(),
      db.from("rc_envio_fila").select("client_id").in("situacao", ["pendente", "enviando"]).in("client_id", data.itens.map((i) => i.clientId)),
    ]);
    const jaNaFila = new Set(((naFila ?? []) as any[]).map((r) => r.client_id));
    const itens = data.itens.filter((i) => !jaNaFila.has(i.clientId));
    const ritmo = ritmoValido(data.ritmo);
    const agenda = agendaEmLotes(itens.length, ritmo, new Date());
    if (itens.length) {
      const linhas = itens.map((it, i) => ({
        lote_id: data.batchId, ordem: i + 1, grupo: agenda[i].grupo, client_id: it.clientId, client_name: it.clientName,
        plates: it.plates, channels: it.channels, template_id: data.templateId, user_id: userId, sent_by: prof?.name || "Envio em massa",
        agendado_para: agenda[i].em.toISOString(),
      }));
      for (let i = 0; i < linhas.length; i += 500) {
        const { error } = await db.from("rc_envio_fila").insert(linhas.slice(i, i + 500));
        if (error) throw new Error(error.message);
      }
      const { rodarFilaReconnectEmSegundoPlano } = await import("./reconnect-envio.server");
      rodarFilaReconnectEmSegundoPlano();
    }
    return {
      agendados: itens.length, pulados: data.itens.length - itens.length, ritmo,
      terminaEm: agenda.length ? agenda[agenda.length - 1].em.toISOString() : null, lotes: agenda.length ? agenda[agenda.length - 1].grupo : 0,
    };
  });

/** Cancela o que ainda não saiu de um envio em lotes (o que já foi enviado fica). */
export const cancelarEnvioReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ batchId: z.string().min(1).max(64) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertReconnect(supabase);
    const { data: rows, error } = await supabase.from("rc_envio_fila")
      .update({ situacao: "cancelado", resultado: "Cancelado antes de sair", updated_at: new Date().toISOString() })
      .eq("lote_id", data.batchId).eq("situacao", "pendente").select("id");
    if (error) throw new Error(error.message);
    return { cancelados: (rows ?? []).length };
  });

/** Canais disponíveis para as notificações (WhatsApp da Central e caixas de e-mail). */
export const canaisReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    await assertReconnect(supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: wa }, { data: em }] = await Promise.all([
      supabaseAdmin.from("channels").select("id, name, is_active, zapi_instance_id").eq("is_active", true).not("zapi_instance_id", "is", null).order("created_at"),
      supabaseAdmin.from("email_channels").select("id, email_address, is_active").eq("is_active", true).order("created_at"),
    ]);
    return {
      whatsapp: (wa || []).map((c: any) => ({ id: c.id as string, nome: (c.name as string) || "WhatsApp" })),
      email: (em || []).map((c: any) => ({ id: c.id as string, nome: c.email_address as string })),
    };
  });

/** Atualiza na carteira do Pós-venda as placas sem comunicação de cada cliente (chamado depois de cada importação). */
export const atualizarRiscoReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertReconnect((context as any).supabase);
    const { sincronizarRiscoReconnect } = await import("./reconnect-risco.server");
    return sincronizarRiscoReconnect();
  });

/**
 * Painel de resultado do Reconnect. A receita (média mensal das faturas, vinda da carteira do Pós-venda)
 * só volta para quem já pode ver esse número: admin, acesso ao Financeiro ou aba Pós-venda do CRM.
 */
export const resultadoReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertReconnect(supabase);
    const [fin, pos, adm] = await Promise.all([
      supabase.rpc("can_access_finance"),
      supabase.rpc("crm_tab_allowed", { _tab: "posvenda" }),
      supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
    ]);
    const comReceita = fin.data === true || pos.data === true || !!adm.data;
    const { dadosResultadoReconnect } = await import("./reconnect-risco.server");
    const { metricasReconnect } = await import("./reconnect");
    const base = await dadosResultadoReconnect(data.de, data.ate, comReceita);
    const m = metricasReconnect({ ...base, de: data.de, ate: data.ate });
    return { ...m, comReceita, vinculados: base.vinculados };
  });

/** Empresas ligadas aos clientes do Reconnect: nome e contatos marcados "Veículo sem comunicação". */
export const contatosEmpresasReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ ids: z.array(z.string().uuid()).max(5000) }).parse)
  .handler(async ({ data, context }) => {
    await assertReconnect((context as any).supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const out: Record<string, { nome: string; phones: string[]; emails: string[]; nomes: string[] }> = {};
    for (let i = 0; i < data.ids.length; i += 200) {
      const { data: rows } = await supabaseAdmin.from("companies").select("id, name, contacts").in("id", data.ids.slice(i, i + 200));
      for (const e of (rows || []) as any[]) {
        const d = destinatariosPorNotificacao(e.contacts, "sem_comunicacao");
        out[e.id] = { nome: e.name, phones: d.phones, emails: d.emails, nomes: d.nomes };
      }
    }
    return out;
  });

/**
 * Unifica os clientes do Reconnect com o cadastro de Empresas (quem tem acesso ao Reconnect):
 * liga cada cliente à empresa (já ligado, nome igual, nome aproximado único ou escolha manual) e leva
 * os telefones/e-mails do cliente para os contatos da empresa marcados "Veículo sem comunicação"
 * (só marca quando o número/e-mail já existe; senão cadastra). Sem `aplicar`, só devolve a prévia.
 */
export const unificarContatosReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ aplicar: z.boolean(), manuais: z.record(z.string().min(1).max(64), z.string().uuid()).optional() }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    // Liberado para quem tem acesso ao Reconnect (admin/gestor ou setor com o menu reconnect).
    await assertReconnect(supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const lerTodas = async (tabela: string, cols: string) => {
      const out: any[] = [];
      for (let de = 0; ; de += 1000) {
        const { data: rows, error } = await supabaseAdmin.from(tabela as any).select(cols).order("id").range(de, de + 999);
        if (error) throw new Error(`${tabela}: ${error.message}`);
        out.push(...(rows || []));
        if (!rows || rows.length < 1000) break;
      }
      return out;
    };
    const [clientes, empresas] = await Promise.all([
      lerTodas("rc_clients", "id, name, company_id, phones, emails, vehicle_count"),
      lerTodas("companies", "id, name, contacts"),
    ]);
    const { planejarUnificacao } = await import("./reconnect-contatos");
    const plano = planejarUnificacao(clientes, empresas, data.manuais ?? {});
    if (!data.aplicar) return { aplicado: false, ...plano, empresas: plano.empresas.map(({ contacts: _c, ...e }) => e) };

    const porCliente = new Map(clientes.map((c: any) => [c.id, c]));
    for (const v of plano.vinculos) {
      if (porCliente.get(v.clientId)?.company_id === v.companyId) continue;
      const { error } = await supabaseAdmin.from("rc_clients" as any).update({ company_id: v.companyId }).eq("id", v.clientId);
      if (error) throw new Error(`Ligar cliente: ${error.message}`);
    }
    for (const e of plano.empresas) {
      const { error } = await supabaseAdmin.from("companies").update({ contacts: e.contacts as any }).eq("id", e.companyId);
      if (error) throw new Error(`Contatos de ${e.companyName}: ${error.message}`);
      // Telefones novos também entram em company_phones (identifica a empresa nas conversas da Central);
      // número que já pertence a outra empresa fica onde está (a coluna é única).
      const novos = e.cadastrados.filter((x) => !x.includes("@"));
      if (novos.length) await supabaseAdmin.from("company_phones").upsert(novos.map((phone_number) => ({ company_id: e.companyId, phone_number, contact_name: "Contato Reconnect" })) as any, { onConflict: "phone_number", ignoreDuplicates: true });
    }
    await supabase.from("rc_activity_logs").insert({
      user_id: userId, action: "unificacao_empresas",
      details: { totais: plano.totais, naoIdentificados: plano.naoIdentificados.map((n) => n.name), manuais: Object.keys(data.manuais ?? {}).length },
    });
    return { aplicado: true, ...plano, empresas: plano.empresas.map(({ contacts: _c, ...e }) => e) };
  });
