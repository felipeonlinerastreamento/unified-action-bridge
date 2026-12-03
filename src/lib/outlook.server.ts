// Helpers para Microsoft Graph (Outlook).
// Dois modos:
//  - Direto (recomendado, fora do Lovable): aplicativo da empresa no Microsoft Entra
//    com MS_GRAPH_TENANT_ID, MS_GRAPH_CLIENT_ID e MS_GRAPH_CLIENT_SECRET. Usa permissões de
//    aplicativo (Mail.ReadWrite, Mail.Send) e acessa cada caixa por /users/<e-mail>.
//  - Antigo: Lovable Connector Gateway (MICROSOFT_OUTLOOK_API_KEY*), só funciona hospedado no Lovable.

const GATEWAY_URL = "https://connector-gateway.lovable.dev/microsoft_outlook";
const GRAPH_URL = "https://graph.microsoft.com/v1.0";

export const DEFAULT_CONNECTION_KEY = "MICROSOFT_OUTLOOK_API_KEY";

/** Nomes possíveis de chaves de conexão do Outlook vinculadas ao projeto. */
const CONNECTION_KEY_NAMES = [
  "MICROSOFT_OUTLOOK_API_KEY",
  "MICROSOFT_OUTLOOK_API_KEY_1",
  "MICROSOFT_OUTLOOK_API_KEY_2",
  "MICROSOFT_OUTLOOK_API_KEY_3",
  "MICROSOFT_OUTLOOK_API_KEY_4",
  "MICROSOFT_OUTLOOK_API_KEY_5",
];

function env(name: string): string {
  return (process.env[name] || "").trim();
}

/** Aplicativo da empresa no Microsoft Entra configurado no servidor. */
export function graphDiretoConfigurado(): boolean {
  return !!(env("MS_GRAPH_TENANT_ID") && env("MS_GRAPH_CLIENT_ID") && env("MS_GRAPH_CLIENT_SECRET"));
}

export function listOutlookConnectionKeys(): string[] {
  // No modo direto há uma conexão só (o aplicativo da empresa); canais antigos com outras chaves continuam valendo.
  if (graphDiretoConfigurado()) return [DEFAULT_CONNECTION_KEY];
  return CONNECTION_KEY_NAMES.filter((name) => env(name).length > 0);
}

let tokenCache: { token: string; expira: number } | null = null;

async function tokenDoAplicativo(): Promise<string> {
  if (tokenCache && tokenCache.expira > Date.now() + 60_000) return tokenCache.token;
  const tenant = env("MS_GRAPH_TENANT_ID");
  const body = new URLSearchParams({
    client_id: env("MS_GRAPH_CLIENT_ID"),
    client_secret: env("MS_GRAPH_CLIENT_SECRET"),
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    const codigo = String(data?.error_codes?.[0] ?? data?.error ?? res.status);
    const motivo =
      codigo === "7000215" || codigo === "invalid_client" ? "segredo do aplicativo inválido ou vencido" :
      codigo === "700016" ? "ID do aplicativo não encontrado nesse diretório" :
      codigo === "90002" || codigo === "900023" ? "ID do diretório (tenant) inválido" :
      `código ${codigo}`;
    throw new Error(`Microsoft recusou o login do aplicativo da empresa (${motivo}). Confira MS_GRAPH_* no servidor.`);
  }
  tokenCache = { token: data.access_token, expira: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  return tokenCache.token;
}

/** Endereço base e cabeçalhos para falar com o Graph, conforme o modo configurado. */
async function graph(connectionKey: string = DEFAULT_CONNECTION_KEY): Promise<{ url: string; headers: Record<string, string> }> {
  if (graphDiretoConfigurado()) {
    return { url: GRAPH_URL, headers: { Authorization: `Bearer ${await tokenDoAplicativo()}`, "Content-Type": "application/json" } };
  }
  const lovableKey = env("LOVABLE_API_KEY") || env("CUSTOM_LOVABLE_API_KEY");
  if (!lovableKey) {
    throw new Error(
      "Integração de e-mail não configurada: falta o aplicativo da empresa no Microsoft (MS_GRAPH_TENANT_ID, MS_GRAPH_CLIENT_ID e MS_GRAPH_CLIENT_SECRET).",
    );
  }
  const connKey = env(connectionKey);
  if (!connKey) {
    throw new Error(
      `Conta Microsoft não vinculada a este projeto (${connectionKey}). Abra Integrações e conecte a conta desta caixa de e-mail.`,
    );
  }
  return {
    url: GATEWAY_URL,
    headers: { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": connKey, "Content-Type": "application/json" },
  };
}

export interface OutlookMessage {
  id: string;
  internetMessageId?: string;
  subject?: string;
  bodyPreview?: string;
  body?: { contentType?: string; content?: string };
  from?: { emailAddress?: { name?: string; address?: string } };
  toRecipients?: Array<{ emailAddress?: { name?: string; address?: string } }>;
  receivedDateTime?: string;
  hasAttachments?: boolean;
  isRead?: boolean;
  conversationId?: string;
}

export interface OutlookProfile {
  displayName?: string;
  mail?: string;
  userPrincipalName?: string;
}

function friendlyError(prefix: string, status: number, data: any): Error {
  const code = data?.error?.code || data?.type || "";
  if (graphDiretoConfigurado() && (status === 401 || status === 403 || code === "ErrorAccessDenied")) {
    return new Error(
      `${prefix}: a Microsoft negou acesso a esta caixa. Confira no Entra se o aplicativo tem Mail.ReadWrite e Mail.Send (permissões de aplicativo) com consentimento do administrador.`,
    );
  }
  if (status === 401) {
    return new Error(
      `${prefix}: acesso recusado pela Microsoft. A conta desta caixa precisa ser reconectada em Integrações.`,
    );
  }
  if (status === 403 || code === "ErrorAccessDenied") {
    return new Error(
      `${prefix}: a conta conectada não tem permissão para ler esta caixa. Conecte a própria conta desta caixa de e-mail.`,
    );
  }
  if (status === 404 && code === "ErrorItemNotFound") {
    return new Error(`${prefix}: o e-mail original não foi encontrado na caixa (pode ter sido excluído).`);
  }
  if (status === 404) {
    return new Error(graphDiretoConfigurado()
      ? `${prefix}: caixa de e-mail não encontrada no Microsoft 365 (confira o endereço do canal).`
      : `${prefix}: caixa de e-mail não encontrada na conta conectada.`);
  }
  const msg = data?.error?.message || data?.message || JSON.stringify(data);
  return new Error(`${prefix} [${status}]: ${msg}`);
}

export async function getOutlookProfile(connectionKey: string = DEFAULT_CONNECTION_KEY): Promise<OutlookProfile> {
  if (graphDiretoConfigurado()) {
    // O aplicativo da empresa não é uma caixa: valida o login e devolve sem e-mail (cada canal usa a própria caixa).
    await tokenDoAplicativo();
    return { displayName: "Aplicativo da empresa (Microsoft 365)" };
  }
  const g = await graph(connectionKey);
  const res = await fetch(`${g.url}/me?$select=id,displayName,mail,userPrincipalName`, { headers: g.headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw friendlyError("Falha ao consultar a conta Microsoft", res.status, data);
  return data;
}

/** Caminho base do Graph para a caixa desejada. */
function mailboxPath(mailbox: string | null | undefined, connectedEmail: string | null | undefined) {
  const target = (mailbox || "").trim().toLowerCase();
  const own = (connectedEmail || "").trim().toLowerCase();
  if (graphDiretoConfigurado()) {
    if (!target) throw new Error("Caixa de e-mail não informada no canal.");
    return `/users/${encodeURIComponent(target)}`;
  }
  if (!target || target === own) return "/me";
  return `/users/${encodeURIComponent(target)}`;
}

export interface MailboxContext {
  connectionKey: string;
  mailbox?: string | null;
  connectedEmail?: string | null;
}

export async function listUnreadMessages(ctx: MailboxContext, limit = 25): Promise<OutlookMessage[]> {
  const params = new URLSearchParams({
    "$filter": "isRead eq false",
    "$orderby": "receivedDateTime asc",
    "$top": String(limit),
    "$select": "id,internetMessageId,subject,bodyPreview,body,from,toRecipients,receivedDateTime,hasAttachments,isRead,conversationId",
  });
  const base = mailboxPath(ctx.mailbox, ctx.connectedEmail);
  const g = await graph(ctx.connectionKey);
  const res = await fetch(`${g.url}${base}/mailFolders/inbox/messages?${params.toString()}`, {
    headers: g.headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw friendlyError("Falha ao ler a caixa de entrada", res.status, data);
  return (data?.value ?? []) as OutlookMessage[];
}

export async function markMessageAsRead(ctx: MailboxContext, messageId: string): Promise<void> {
  const base = mailboxPath(ctx.mailbox, ctx.connectedEmail);
  const g = await graph(ctx.connectionKey);
  const res = await fetch(`${g.url}${base}/messages/${encodeURIComponent(messageId)}`, {
    method: "PATCH",
    headers: g.headers,
    body: JSON.stringify({ isRead: true }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw friendlyError("Falha ao marcar e-mail como lido", res.status, data);
  }
}

export function htmlToPlainText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface InlineImage { name: string; contentType: string; base64: string; cid: string }

/**
 * Garante um ID válido: o Exchange troca o ID quando a mensagem muda de pasta.
 * Se o ID salvo não existir mais, procura pelo internetMessageId (imutável).
 */
export async function resolveMessageId(
  ctx: MailboxContext,
  messageId: string,
  internetMessageId?: string | null,
): Promise<string> {
  const base = mailboxPath(ctx.mailbox, ctx.connectedEmail);
  const g = await graph(ctx.connectionKey);
  const headers = g.headers;
  const res = await fetch(`${g.url}${base}/messages/${encodeURIComponent(messageId)}?$select=id`, { headers });
  if (res.ok) return messageId;
  const data = await res.json().catch(() => ({}));
  if (res.status !== 404 || !internetMessageId) throw friendlyError("Falha ao localizar e-mail", res.status, data);
  const filter = `internetMessageId eq '${internetMessageId.replace(/'/g, "''")}'`;
  const sRes = await fetch(`${g.url}${base}/messages?$filter=${encodeURIComponent(filter)}&$select=id&$top=1`, { headers });
  const sData = await sRes.json().catch(() => ({}));
  if (!sRes.ok) throw friendlyError("Falha ao localizar e-mail", sRes.status, sData);
  const found = sData?.value?.[0]?.id;
  if (!found) throw new Error("O e-mail original não foi encontrado em nenhuma pasta da caixa (pode ter sido excluído).");
  return found;
}

/** Responde (reply) a uma mensagem do Outlook mantendo a conversa. */
export async function replyToMessage(
  ctx: MailboxContext,
  messageId: string,
  html: string,
  images: InlineImage[] = [],
  replyAll = false,
): Promise<void> {
  {
    const { modoTesteAtivo, registrarPrevia } = await import("@/lib/modo-teste.server");
    if (modoTesteAtivo()) {
      await registrarPrevia({ canal: "email", destino: ctx.mailbox ?? null, resumo: `Resposta de e-mail (${replyAll ? "a todos" : "remetente"})`, conteudo: htmlToPlainText(html), detalhe: { messageId } });
      return;
    }
  }
  const base = mailboxPath(ctx.mailbox, ctx.connectedEmail);
  const g = await graph(ctx.connectionKey);
  const headers = g.headers;
  // 1) cria rascunho de resposta
  const draftRes = await fetch(`${g.url}${base}/messages/${encodeURIComponent(messageId)}/${replyAll ? "createReplyAll" : "createReply"}`, {
    method: "POST", headers, body: JSON.stringify({}),
  });
  const draft = await draftRes.json().catch(() => ({}));
  if (!draftRes.ok) throw friendlyError("Falha ao criar resposta", draftRes.status, draft);
  const quoted = draft?.body?.content || "";
  // 2) define corpo (nova resposta + histórico citado)
  const patchRes = await fetch(`${g.url}${base}/messages/${encodeURIComponent(draft.id)}`, {
    method: "PATCH", headers,
    body: JSON.stringify({ body: { contentType: "HTML", content: `${html}<br/>${quoted}` } }),
  });
  if (!patchRes.ok) throw friendlyError("Falha ao montar resposta", patchRes.status, await patchRes.json().catch(() => ({})));
  // 3) anexa imagens inline (assinatura)
  for (const img of images) {
    const aRes = await fetch(`${g.url}${base}/messages/${encodeURIComponent(draft.id)}/attachments`, {
      method: "POST", headers,
      body: JSON.stringify({
        "@odata.type": "#microsoft.graph.fileAttachment",
        name: img.name, contentType: img.contentType, contentBytes: img.base64,
        isInline: true, contentId: img.cid,
      }),
    });
    if (!aRes.ok) throw friendlyError("Falha ao anexar assinatura", aRes.status, await aRes.json().catch(() => ({})));
  }
  // 4) envia
  const sendRes = await fetch(`${g.url}${base}/messages/${encodeURIComponent(draft.id)}/send`, {
    method: "POST", headers,
  });
  if (!sendRes.ok) throw friendlyError("Falha ao enviar e-mail", sendRes.status, await sendRes.json().catch(() => ({})));
}

export interface Recipient { address: string; name?: string; kind: "to" | "cc" }

/** Lê destinatários (Para e Cópia) de uma mensagem. */
export async function getMessageRecipients(ctx: MailboxContext, messageId: string): Promise<Recipient[]> {
  const base = mailboxPath(ctx.mailbox, ctx.connectedEmail);
  const g = await graph(ctx.connectionKey);
  const res = await fetch(`${g.url}${base}/messages/${encodeURIComponent(messageId)}?$select=toRecipients,ccRecipients`, {
    headers: g.headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw friendlyError("Falha ao ler destinatários", res.status, data);
  const map = (arr: any[], kind: "to" | "cc") => (arr || [])
    .map((r) => ({ address: String(r?.emailAddress?.address || "").toLowerCase(), name: r?.emailAddress?.name, kind }))
    .filter((r) => r.address);
  return [...map(data.toRecipients, "to"), ...map(data.ccRecipients, "cc")];
}

/** Envia um e-mail novo (fora de uma conversa existente) pela caixa conectada. */
export async function sendNewMail(
  ctx: MailboxContext,
  opts: { to: string[]; subject: string; html: string; images?: InlineImage[] },
): Promise<void> {
  {
    const { modoTesteAtivo, registrarPrevia } = await import("@/lib/modo-teste.server");
    if (modoTesteAtivo()) {
      await registrarPrevia({ canal: "email", destino: opts.to.join(", "), resumo: `E-mail: ${opts.subject}`, conteudo: htmlToPlainText(opts.html) });
      return;
    }
  }
  const base = mailboxPath(ctx.mailbox, ctx.connectedEmail);
  const g = await graph(ctx.connectionKey);
  const message: Record<string, unknown> = {
    subject: opts.subject,
    body: { contentType: "HTML", content: opts.html },
    toRecipients: opts.to.map((address) => ({ emailAddress: { address } })),
  };
  if (opts.images?.length) {
    message.attachments = opts.images.map((img) => ({
      "@odata.type": "#microsoft.graph.fileAttachment",
      name: img.name, contentType: img.contentType, contentBytes: img.base64,
      isInline: true, contentId: img.cid,
    }));
  }
  const res = await fetch(`${g.url}${base}/sendMail`, {
    method: "POST",
    headers: g.headers,
    body: JSON.stringify({ message, saveToSentItems: true }),
  });
  if (!res.ok) throw friendlyError("Falha ao enviar e-mail", res.status, await res.json().catch(() => ({})));
}

/** E-mails da caixa de entrada recebidos depois de `desdeIso` (mais antigos primeiro), só com anexo. */
export async function listMessagesSince(ctx: MailboxContext, desdeIso: string, limit = 30): Promise<OutlookMessage[]> {
  const params = new URLSearchParams({
    "$filter": `receivedDateTime ge ${new Date(desdeIso).toISOString()} and hasAttachments eq true`,
    "$orderby": "receivedDateTime asc",
    "$top": String(limit),
    "$select": "id,internetMessageId,subject,bodyPreview,from,receivedDateTime,hasAttachments,isRead",
  });
  const base = mailboxPath(ctx.mailbox, ctx.connectedEmail);
  const g = await graph(ctx.connectionKey);
  const res = await fetch(`${g.url}${base}/mailFolders/inbox/messages?${params.toString()}`, { headers: g.headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw friendlyError("Falha ao ler a caixa de entrada", res.status, data);
  return (data?.value ?? []) as OutlookMessage[];
}

export type OutlookAnexo = { id: string; name: string; contentType: string; size: number; contentBytes: string; isInline?: boolean };

/** Anexos de arquivo de um e-mail (conteúdo em base64). */
export async function listFileAttachments(ctx: MailboxContext, messageId: string): Promise<OutlookAnexo[]> {
  const base = mailboxPath(ctx.mailbox, ctx.connectedEmail);
  const g = await graph(ctx.connectionKey);
  const res = await fetch(`${g.url}${base}/messages/${encodeURIComponent(messageId)}/attachments`, { headers: g.headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw friendlyError("Falha ao ler os anexos", res.status, data);
  return ((data?.value ?? []) as any[])
    .filter((a) => String(a["@odata.type"] || "").toLowerCase().includes("fileattachment") && a.contentBytes)
    .map((a) => ({ id: a.id, name: a.name || "anexo", contentType: a.contentType || "application/octet-stream", size: a.size || 0, contentBytes: a.contentBytes, isInline: !!a.isInline }));
}
