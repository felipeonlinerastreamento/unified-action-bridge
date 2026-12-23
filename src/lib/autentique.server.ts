/**
 * Cliente da API do Autentique (GraphQL v2). Server-only.
 * Variáveis do projeto: AUTENTIQUE_API_TOKEN (obrigatória), AUTENTIQUE_SANDBOX=true para testes
 * (documentos não consomem créditos), AUTENTIQUE_WEBHOOK_SECRET para conferir a assinatura do webhook.
 */
const URL_API = "https://api.autentique.com.br/v2/graphql";

/**
 * Configuração: variável de ambiente primeiro; senão o que foi salvo na tela
 * (tabela integracoes_segredos, só o servidor lê). Guardada em memória por 60 s.
 */
type Config = { token: string | null; token2: string | null; sandbox: boolean; segredo: string | null; origemToken: "ambiente" | "tela" | null };

/**
 * Duas contas do Autentique: a principal (envia os contratos novos) e, opcional, uma segunda conta
 * só para trazer e acompanhar os documentos criados nela (ex.: o login comercial@). Contrato da segunda
 * conta guarda `dados.conta_autentique = "segunda"`.
 */
export type ContaAutentique = "principal" | "segunda";
export const contaDoContrato = (c: { dados?: any } | null | undefined): ContaAutentique =>
  c?.dados?.conta_autentique === "segunda" ? "segunda" : "principal";
let cache: { em: number; cfg: Config } | null = null;

export function limparCacheAutentique() { cache = null; }

export async function configAutentique(): Promise<Config> {
  if (cache && Date.now() - cache.em < 60_000) return cache.cfg;
  let salvos: Record<string, string> = {};
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).from("integracoes_segredos").select("chave, valor").like("chave", "AUTENTIQUE_%");
    salvos = Object.fromEntries((data || []).map((r: any) => [r.chave, r.valor]));
  } catch { /* tabela ainda não existe: só ambiente */ }
  const envToken = process.env.AUTENTIQUE_API_TOKEN || null;
  const sim = (v?: string | null) => /^(1|true|sim|yes)$/i.test(v || "");
  const cfg: Config = {
    token: envToken || salvos.AUTENTIQUE_API_TOKEN || null,
    token2: process.env.AUTENTIQUE_API_TOKEN_2 || salvos.AUTENTIQUE_API_TOKEN_2 || null,
    origemToken: envToken ? "ambiente" : salvos.AUTENTIQUE_API_TOKEN ? "tela" : null,
    sandbox: process.env.AUTENTIQUE_SANDBOX != null ? sim(process.env.AUTENTIQUE_SANDBOX) : sim(salvos.AUTENTIQUE_SANDBOX),
    segredo: process.env.AUTENTIQUE_WEBHOOK_SECRET || salvos.AUTENTIQUE_WEBHOOK_SECRET || null,
  };
  cache = { em: Date.now(), cfg };
  return cfg;
}

export const autentiqueConfigurado = async () => !!(await configAutentique()).token;
export const autentiqueSandbox = async () => (await configAutentique()).sandbox;

async function token(conta: ContaAutentique = "principal"): Promise<string> {
  const cfg = await configAutentique();
  const t = conta === "segunda" ? cfg.token2 : cfg.token;
  if (!t) throw new Error(conta === "segunda"
    ? "Chave da segunda conta do Autentique não configurada. Cadastre em Configurações › Integrações."
    : "Chave do Autentique não configurada. Cadastre em Configurações › Integrações.");
  return t;
}

async function lerResposta(res: Response) {
  const txt = await res.text();
  let json: any = null;
  try { json = JSON.parse(txt); } catch { /* resposta não-JSON */ }
  if (!res.ok || json?.errors?.length) {
    const msg = json?.errors?.map((e: any) => e.message).join("; ") || txt.slice(0, 300) || `HTTP ${res.status}`;
    throw new Error(`Autentique: ${msg}`);
  }
  return json?.data;
}

export type SignatarioAutentique = {
  nome: string;
  email?: string | null;
  telefone?: string | null; // +55...
  acao: "SIGN" | "SIGN_AS_A_WITNESS";
  cpf?: string | null;
  verificacao?: "LIVE" | "PF_FACIAL" | "UPLOAD" | null;
};

const CRIAR = `mutation CreateDocumentMutation($document: DocumentInput!, $signers: [SignerInput!]!, $file: Upload!, $sandbox: Boolean) {
  createDocument(document: $document, signers: $signers, file: $file, sandbox: $sandbox) {
    id name created_at
    signatures { public_id name email action { name } link { short_link } }
  }
}`;

export async function criarDocumentoAutentique(opts: { nome: string; pdf: Uint8Array; arquivo: string; signatarios: SignatarioAutentique[] }) {
  const signers = opts.signatarios.map((s) => {
    const base: any = { name: s.nome, action: s.acao };
    if (s.email) base.email = s.email;
    else if (s.telefone) { base.phone = s.telefone; base.delivery_method = "DELIVERY_METHOD_WHATSAPP"; }
    if (s.cpf) base.configs = { cpf: s.cpf };
    if (s.verificacao) base.security_verifications = [{ type: s.verificacao }];
    return base;
  });
  await bloquearEmModoTeste(`criar documento "${opts.nome}"`, { signers });
  const form = new FormData();
  form.append("operations", JSON.stringify({
    query: CRIAR,
    variables: { document: { name: opts.nome }, signers, file: null, sandbox: await autentiqueSandbox() },
  }));
  form.append("map", JSON.stringify({ file: ["variables.file"] }));
  form.append("file", new Blob([new Uint8Array(opts.pdf)], { type: "application/pdf" }), opts.arquivo);
  const res = await fetch(URL_API, { method: "POST", headers: { Authorization: `Bearer ${await token()}` }, body: form });
  const data = await lerResposta(res);
  return data.createDocument as { id: string; signatures: { public_id: string; name: string | null; email: string | null; action: { name: string } | null; link: { short_link: string } | null }[] };
}

// O id vai escrito na própria consulta (string JSON): os ids do Autentique nem sempre são UUID,
// e declarar `$id: UUID!` faz a API recusar ids no formato de hash.
const consultarQuery = (id: string) => `query {
  document(id: ${JSON.stringify(id)}) {
    id name
    files { original signed }
    signatures {
      public_id name email
      action { name }
      user { name email phone }
      viewed { ...ev } signed { ...ev } rejected { ...ev }
    }
  }
}
fragment ev on Event { ip reason created_at geolocation { city state country } }`;

export async function consultarDocumentoAutentique(id: string, conta: ContaAutentique = "principal") {
  const res = await fetch(URL_API, {
    method: "POST",
    headers: { Authorization: `Bearer ${await token(conta)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: consultarQuery(id) }),
  });
  const data = await lerResposta(res);
  return data.document as any;
}

/** Confere o cabeçalho X-Autentique-Signature (HMAC-SHA256 do corpo bruto, hex). */
export async function webhookValido(corpo: string, assinatura: string | null): Promise<boolean> {
  const segredo = (await configAutentique()).segredo;
  if (!segredo) return true; // sem segredo configurado, o webhook só dispara uma consulta à API (não confia no corpo)
  if (!assinatura) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(corpo)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const a = assinatura.trim().toLowerCase();
  if (a.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ a.charCodeAt(i);
  return diff === 0;
}

/** Modo teste: nada é gravado no Autentique (prévia registrada e erro claro para a tela). */
async function bloquearEmModoTeste(oque: string, detalhe: unknown) {
  const { modoTesteAtivo, registrarPrevia, resumoCorpo, ModoTesteBloqueado } = await import("@/lib/modo-teste.server");
  if (!modoTesteAtivo()) return;
  await registrarPrevia({ canal: "autentique", resumo: `Autentique: ${oque}`, conteudo: resumoCorpo(detalhe), bloqueado: true });
  throw new ModoTesteBloqueado(`o envio ao Autentique (${oque})`);
}

async function consulta(query: string, variables: Record<string, unknown> = {}, conta: ContaAutentique = "principal") {
  if (/^\s*mutation\b/.test(query)) await bloquearEmModoTeste(query.trim().split(/[({\s]/).slice(0, 3).join(" "), variables);
  const res = await fetch(URL_API, {
    method: "POST",
    headers: { Authorization: `Bearer ${await token(conta)}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  return lerResposta(res);
}

/** Conta ligada à chave (para a tela de Integrações). */
export async function contaAutentique(conta: ContaAutentique = "principal") {
  const data = await consulta(`query { me { name email organization { name cnpj } subscription { has_premium_features documents credits } } }`, {}, conta);
  return data.me as { name: string; email: string; organization?: { name: string; cnpj: string | null } | null; subscription?: { has_premium_features: boolean; documents: number | null; credits: number | null } | null };
}

/** Lista documentos da conta (página começa em 1). */
export async function listarDocumentosAutentique(page: number, limit = 60, conta: ContaAutentique = "principal") {
  const data = await consulta(`query ($limit: Int!, $page: Int!) {
    documents(limit: $limit, page: $page) {
      total
      data {
        id name created_at
        files { original signed }
        signatures {
          public_id name email created_at
          action { name }
          link { short_link }
          user { name email }
          viewed { created_at ip }
          signed { created_at ip }
          rejected { created_at ip reason }
        }
      }
    }
  }`, { limit, page }, conta);
  return data.documents as { total: number; data: any[] };
}

/** Reenvia o convite de assinatura pelo próprio Autentique (mesmo canal do envio). */
export async function reenviarAssinaturasAutentique(publicIds: string[], conta: ContaAutentique = "principal") {
  const data = await consulta(`mutation { resendSignatures(public_ids: ${JSON.stringify(publicIds)}) }`, {}, conta);
  return data?.resendSignatures === true;
}

/** Gera o link de assinatura de um signatário, para mandar por outro canal (WhatsApp/e-mail do Gestão Online). */
export async function linkAssinaturaAutentique(publicId: string, conta: ContaAutentique = "principal"): Promise<string | null> {
  const data = await consulta(`mutation { createLinkToSignature(public_id: ${JSON.stringify(publicId)}) { short_link } }`, {}, conta);
  return data?.createLinkToSignature?.short_link ?? null;
}

/** Pastas da conta (primeira página grande; o Autentique pagina). */
export async function listarPastasAutentique(): Promise<{ id: string; name: string; path: string | null }[]> {
  const out: { id: string; name: string; path: string | null }[] = [];
  for (let page = 1; page <= 10; page++) {
    const data = await consulta(`query { folders(limit: 100, page: ${page}, display_children: true) { data { id name path subfolders { id name path } } has_more_pages } }`);
    const f = data?.folders;
    for (const x of f?.data || []) {
      out.push({ id: x.id, name: x.name, path: x.path ?? null });
      for (const s of x.subfolders || []) out.push({ id: s.id, name: s.name, path: s.path ?? null });
    }
    if (!f?.has_more_pages) break;
  }
  return out;
}

export async function criarPastaAutentique(nome: string): Promise<{ id: string; name: string }> {
  const data = await consulta(`mutation ($folder: FolderInput!) { createFolder(folder: $folder) { id name } }`, { folder: { name: nome } });
  return data.createFolder;
}

/** Move o documento para a pasta (null tira da pasta). `atual` é a pasta onde ele está, se conhecida. */
export async function moverDocumentoAutentique(documentoId: string, pastaId: string | null, atual?: string | null) {
  const args = [`document_id: ${JSON.stringify(documentoId)}`, `folder_id: ${pastaId ? JSON.stringify(pastaId) : "null"}`];
  if (atual) args.push(`current_folder_id: ${JSON.stringify(atual)}`);
  await consulta(`mutation { moveDocumentToFolder(${args.join(", ")}) }`);
}
