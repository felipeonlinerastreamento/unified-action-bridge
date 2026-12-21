// Envio da notificação do Reconnect para um cliente (WhatsApp da Central e caixa de e-mail), usado pelo
// envio na hora (tela) e pela fila do envio em massa em lotes (servidor, sem usuário na tela).
import { buildNotificationMessage } from "@/lib/reconnect";
import { destinatariosPorNotificacao } from "@/lib/contato-notificacoes";

export type EnvioReconnect = {
  clientId: string; plates: string[]; templateId: string; channels: ("whatsapp" | "email")[]; batchId?: string;
  /** Quem envia (para assinatura do e-mail e histórico); vazio na fila sem usuário. */
  userId?: string | null; sentBy?: string;
};
export type ResultadoEnvioReconnect = {
  whatsapp?: { ok: boolean; enviados: number; erro?: string }; email?: { ok: boolean; enviados: number; erro?: string }; channels: string[];
};

/** db: cliente do Supabase usado para ler e gravar (o do usuário na tela, ou o do servidor na fila). */
export async function enviarNotificacaoCore(db: any, p: EnvioReconnect): Promise<ResultadoEnvioReconnect> {
  const supabase = db;
  const userId = p.userId ?? null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: client }, { data: tpl }, { data: closing }, { data: settings }, { data: prof }]: any[] = await Promise.all([
      supabase.from("rc_clients").select("id, name, emails, phones, company_id").eq("id", p.clientId).maybeSingle(),
      supabase.from("rc_message_templates").select("name, subject, body").eq("id", p.templateId).maybeSingle(),
      supabase.from("rc_message_templates").select("body").eq("is_closing_template", true).maybeSingle(),
      supabase.from("rc_settings").select("whatsapp_channel_id, email_channel_id").eq("id", 1).maybeSingle(),
      userId ? supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    if (!client) throw new Error("Cliente não encontrado no Reconnect.");
    if (!tpl) throw new Error("Modelo de mensagem não encontrado.");
    // Destinatários: só os contatos da empresa ligada marcados "Veículo sem comunicação" (Empresas › Contatos).
    let daEmpresa = { phones: [] as string[], emails: [] as string[] };
    let contatosEmpresa: any[] = [];
    if (client.company_id) {
      const { data: comp } = await supabaseAdmin.from("companies").select("contacts").eq("id", client.company_id).maybeSingle();
      contatosEmpresa = Array.isArray((comp as any)?.contacts) ? (comp as any).contacts : [];
      daEmpresa = destinatariosPorNotificacao(contatosEmpresa, "sem_comunicacao");
    }
    const soDig = (v: unknown) => String(v ?? "").replace(/\D/g, "");
    const nomeDoTelefone = (ph: string) => {
      const d = soDig(ph);
      const c = contatosEmpresa.find((x) => { const cd = soDig(x?.phone); return cd && (d.endsWith(cd.slice(-8)) || cd.endsWith(d.slice(-8))); });
      return c?.name ? String(c.name) : "";
    };
    const nomeDoEmail = (em: string) => {
      const c = contatosEmpresa.find((x) => String(x?.email ?? "").trim().toLowerCase() === em.toLowerCase());
      return c?.name ? String(c.name) : "";
    };
    const recipients: { nome: string; canal: "whatsapp" | "email"; destino: string; ok: boolean; erro?: string }[] = [];
    const semEmpresa = !client.company_id;
    const phones: string[] = daEmpresa.phones;
    const emails: string[] = daEmpresa.emails;
    // A planilha pode trazer a placa dentro do texto ("I/BYD-DOLPHIN-MINI-TCL5A74", "SSO-3F57-(53)"):
    // a mensagem lista só a placa, sem repetir.
    const { extrairPlaca } = await import("./reconnect");
    const placasMsg = [...new Set(p.plates.map((p) => extrairPlaca(p) || p))];
    const message = buildNotificationMessage(tpl.body, client.name, placasMsg);
    const result: { whatsapp?: { ok: boolean; enviados: number; erro?: string }; email?: { ok: boolean; enviados: number; erro?: string } } = {};
    const sentChannels: string[] = [];

    if (p.channels.includes("whatsapp")) {
      try {
        if (!phones.length) throw new Error(semEmpresa ? "Cliente sem empresa ligada no cadastro de Empresas." : "Nenhum contato da empresa marcado \"Veículo sem comunicação\" com telefone.");
        let channelId = settings?.whatsapp_channel_id as string | null;
        if (!channelId) {
          const { data: ch } = await supabaseAdmin.from("channels").select("id").eq("is_active", true).not("zapi_instance_id", "is", null).order("created_at").limit(1).maybeSingle();
          channelId = (ch as any)?.id ?? null;
        }
        if (!channelId) throw new Error("Nenhum canal de WhatsApp ativo. Escolha um em Reconnect › Configurações.");
        const { loadZapiChannel, zapiSendText } = await import("./zapi.server");
        const channel = await loadZapiChannel(supabaseAdmin, channelId);
        let enviados = 0;
        const erros: string[] = [];
        for (const phone of phones) {
          try {
            await zapiSendText(channel, phone, message);
            if (closing?.body) await zapiSendText(channel, phone, String(closing.body).replace(/\{cliente\}/gi, client.name));
            enviados++;
            recipients.push({ nome: nomeDoTelefone(phone), canal: "whatsapp", destino: phone, ok: true });
          } catch (e: any) {
            erros.push(`${phone}: ${e?.message ?? e}`);
            recipients.push({ nome: nomeDoTelefone(phone), canal: "whatsapp", destino: phone, ok: false, erro: String(e?.message ?? e) });
          }
        }
        result.whatsapp = { ok: enviados > 0, enviados, erro: erros.join("; ") || undefined };
        if (enviados > 0) sentChannels.push("whatsapp");
      } catch (e: any) {
        result.whatsapp = { ok: false, enviados: 0, erro: e?.message ?? "Falha no WhatsApp" };
      }
    }

    if (p.channels.includes("email")) {
      try {
        if (!emails.length) throw new Error(semEmpresa ? "Cliente sem empresa ligada no cadastro de Empresas." : "Nenhum contato da empresa marcado \"Veículo sem comunicação\" com e-mail.");
        const q = supabaseAdmin.from("email_channels").select("email_address, connection_key");
        const { data: ch } = settings?.email_channel_id
          ? await q.eq("id", settings.email_channel_id).maybeSingle()
          : await q.eq("is_active", true).order("created_at").limit(1).maybeSingle();
        if (!ch) throw new Error("Nenhuma caixa de e-mail ativa no Gestão Online.");
        const { getOutlookProfile, sendNewMail, DEFAULT_CONNECTION_KEY } = await import("./outlook.server");
        const { escapeHtml, loadSignature } = await import("./crm-proposal.functions");
        const connectionKey = (ch as any).connection_key || DEFAULT_CONNECTION_KEY;
        const me = await getOutlookProfile(connectionKey);
        const ctx = { connectionKey, mailbox: (ch as any).email_address, connectedEmail: me.mail || me.userPrincipalName || null };
        const sig = userId ? await loadSignature(supabaseAdmin as any, userId) : { html: "", images: [] as any[] };
        const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1f2937">${escapeHtml(message).replace(/\n/g, "<br/>")}${sig.html}</div>`;
        await sendNewMail(ctx, {
          to: emails,
          subject: (tpl.subject || "Veículos sem comunicação").replace(/\{cliente\}/gi, client.name),
          html,
          images: sig.images,
        });
        result.email = { ok: true, enviados: emails.length };
        for (const em of emails) recipients.push({ nome: nomeDoEmail(em), canal: "email", destino: em, ok: true });
        sentChannels.push("email");
      } catch (e: any) {
        result.email = { ok: false, enviados: 0, erro: e?.message ?? "Falha no e-mail" };
        for (const em of emails) recipients.push({ nome: nomeDoEmail(em), canal: "email", destino: em, ok: false, erro: result.email.erro });
      }
    }

    const erro = [result.whatsapp?.erro, result.email?.erro].filter(Boolean).join(" | ");
    const sentBy = p.sentBy || prof?.name || "Usuário";
    await supabase.from("rc_notification_logs").insert({
      client_id: client.id, client_name: client.name, sent_by: sentBy, plates: p.plates, channels: sentChannels,
      template_name: tpl.name, status: sentChannels.length ? (erro ? "partial" : "success") : "error", error_message: erro, batch_id: p.batchId ?? "",
      recipients,
    } as any);
    if (sentChannels.length) {
      const { data: veics } = await supabase.from("rc_vehicles").select("id, notifications").eq("client_id", client.id).in("plate", p.plates);
      for (const v of veics || []) await supabase.from("rc_vehicles").update({ notifications: Number(v.notifications || 0) + 1 }).eq("id", v.id);
      await supabase.from("rc_activity_logs").insert({ user_id: userId, action: "notification", details: { client: client.name, plates: p.plates, channels: sentChannels } });
    }
    return { ...result, channels: sentChannels };
}

// ------------------------------------------------------------------ fila do envio em massa em lotes
async function adminDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

/** Manda os itens da fila que já venceram (um por vez, cada um travado antes de sair). */
export async function processarFilaReconnect(limite = 20) {
  const db = await adminDb();
  // Item que ficou "enviando" (servidor reiniciou no meio) há mais de 10 min volta para a fila.
  await db.from("rc_envio_fila").update({ situacao: "pendente", updated_at: new Date().toISOString() })
    .eq("situacao", "enviando").lt("updated_at", new Date(Date.now() - 10 * 60_000).toISOString());
  const { data: itens } = await db.from("rc_envio_fila").select("id, lote_id, client_id, plates, channels, template_id, user_id, sent_by")
    .eq("situacao", "pendente").lte("agendado_para", new Date().toISOString()).order("agendado_para").limit(limite);
  let enviados = 0, erros = 0;
  for (const it of (itens ?? []) as any[]) {
    const { data: peguei } = await db.from("rc_envio_fila").update({ situacao: "enviando", updated_at: new Date().toISOString() })
      .eq("id", it.id).eq("situacao", "pendente").select("id");
    if (!peguei?.length) continue;
    let situacao = "erro", resultado = "";
    try {
      const r = await enviarNotificacaoCore(db, {
        clientId: it.client_id, plates: it.plates ?? [], templateId: it.template_id, channels: it.channels ?? [],
        batchId: it.lote_id, userId: it.user_id, sentBy: it.sent_by,
      });
      const partes = [
        r.whatsapp && (r.whatsapp.ok ? `WhatsApp: ${r.whatsapp.enviados} enviado(s)${r.whatsapp.erro ? ` (falhas: ${r.whatsapp.erro})` : ""}` : `WhatsApp falhou: ${r.whatsapp.erro}`),
        r.email && (r.email.ok ? `E-mail: ${r.email.enviados} destinatário(s)` : `E-mail falhou: ${r.email.erro}`),
      ].filter(Boolean);
      situacao = r.channels.length ? "enviado" : "erro";
      resultado = partes.join(" · ") || "Nada enviado.";
    } catch (e: any) {
      resultado = String(e?.message ?? e).slice(0, 500);
    }
    await db.from("rc_envio_fila").update({ situacao, resultado, enviado_em: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", it.id);
    if (situacao === "enviado") enviados++; else erros++;
  }
  return { enviados, erros };
}

let filaRodando = false;
/** Segue mandando no horário de cada item enquanto o próximo estiver a até 5 min (o pg_cron cobre o resto). */
export function rodarFilaReconnectEmSegundoPlano() {
  if (filaRodando) return;
  filaRodando = true;
  void (async () => {
    try {
      for (let volta = 0; volta < 5000; volta++) {
        await processarFilaReconnect();
        const db = await adminDb();
        const { data } = await db.from("rc_envio_fila").select("agendado_para").eq("situacao", "pendente")
          .order("agendado_para").limit(1).maybeSingle();
        if (!data?.agendado_para) break;
        const espera = new Date(data.agendado_para).getTime() - Date.now();
        if (espera > 5 * 60_000) break;
        await new Promise((r) => setTimeout(r, Math.max(500, Math.min(espera + 200, 60_000))));
      }
    } catch (e) {
      console.warn("[reconnect] fila de envio parou", e instanceof Error ? e.message : e);
    } finally {
      filaRodando = false;
    }
  })();
}
