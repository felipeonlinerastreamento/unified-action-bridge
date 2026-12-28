/**
 * Leitura do Google Drive fora do Lovable: conta de serviço Google (JSON da chave em
 * GOOGLE_SERVICE_ACCOUNT_JSON no ambiente ou em integracoes_segredos, salva por admin em
 * Configurações › Integrações › Google Drive). A pasta precisa estar compartilhada com o e-mail da conta de serviço.
 * Sem conta de serviço, usa o connector-gateway do Lovable (google-drive.server.ts), se configurado.
 */
const CHAVE = "GOOGLE_SERVICE_ACCOUNT_JSON";
const API = "https://www.googleapis.com";
const GATEWAY = "https://connector-gateway.lovable.dev/google_drive";

type ContaServico = { client_email: string; private_key: string; token_uri?: string };

export type ArquivoDrive = {
  id: string;
  name: string;
  mimeType: string;
  createdTime?: string;
  modifiedTime?: string;
  webViewLink?: string;
};

let cache: { conta: ContaServico | null; em: number } | null = null;
let token: { valor: string; expira: number; email: string } | null = null;

async function adminDb(): Promise<any> {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

/** Tira o que o copiar/colar costuma trazer junto: BOM, espaços e aspas tipográficas. */
export function limparJsonColado(json: string): string {
  return String(json || "").replace(/^\uFEFF/, "").replace(/[\u201C\u201D]/g, '"').trim();
}

export function lerContaServico(json: string): ContaServico | null {
  try {
    const j = JSON.parse(limparJsonColado(json));
    if (j && typeof j.client_email === "string" && typeof j.private_key === "string" && j.private_key.includes("PRIVATE KEY")) {
      return { client_email: j.client_email, private_key: j.private_key, token_uri: j.token_uri };
    }
  } catch { /* inválido */ }
  return null;
}

async function contaServico(): Promise<ContaServico | null> {
  if (cache && Date.now() - cache.em < 60_000) return cache.conta;
  let bruto = process.env[CHAVE] || "";
  if (!bruto) {
    const { data } = await (await adminDb()).from("integracoes_segredos").select("valor").eq("chave", CHAVE).maybeSingle();
    bruto = data?.valor || "";
  }
  const conta = bruto ? lerContaServico(bruto) : null;
  cache = { conta, em: Date.now() };
  return conta;
}

export function limparCacheDriveLeitura() { cache = null; token = null; }

const b64url = (bytes: Uint8Array | string) => {
  const b = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function tokenContaServico(conta: ContaServico): Promise<string> {
  if (token && token.email === conta.client_email && token.expira > Date.now() + 60_000) return token.valor;
  const pem = conta.private_key.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const chave = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const agora = Math.floor(Date.now() / 1000);
  const aud = conta.token_uri || "https://oauth2.googleapis.com/token";
  const corpo = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: conta.client_email, scope: "https://www.googleapis.com/auth/drive.readonly", aud, iat: agora, exp: agora + 3600,
  }))}`;
  const assinatura = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chave, new TextEncoder().encode(corpo)));
  const res = await fetch(aud, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${corpo}.${b64url(assinatura)}` }),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) throw new Error(`Google recusou a conta de serviço: ${j?.error_description || j?.error || `HTTP ${res.status}`}`);
  token = { valor: j.access_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000, email: conta.client_email };
  return token.valor;
}

/** Como o Drive será lido agora: conta de serviço, gateway do Lovable ou nenhum. */
export async function modoDriveLeitura(): Promise<{ modo: "conta_servico" | "lovable" | "nenhum"; email: string | null }> {
  const conta = await contaServico();
  if (conta) return { modo: "conta_servico", email: conta.client_email };
  if (process.env.LOVABLE_API_KEY && process.env.GOOGLE_DRIVE_API_KEY) return { modo: "lovable", email: null };
  return { modo: "nenhum", email: null };
}

async function driveFetch(caminho: string, extra?: Record<string, string>): Promise<Response> {
  const conta = await contaServico();
  if (conta) {
    const t = await tokenContaServico(conta);
    return fetch(`${API}${caminho}`, { headers: { ...(extra ?? {}), Authorization: `Bearer ${t}` } });
  }
  const lk = process.env.LOVABLE_API_KEY, dk = process.env.GOOGLE_DRIVE_API_KEY;
  if (lk && dk) return fetch(`${GATEWAY}${caminho}`, { headers: { ...(extra ?? {}), Authorization: `Bearer ${lk}`, "X-Connection-Api-Key": dk } });
  throw new Error("Google Drive não configurado: cadastre a chave da conta de serviço Google em Configurações › Integrações › Google Drive.");
}

async function erroDrive(res: Response, oque: string): Promise<never> {
  const txt = await res.text().catch(() => "");
  let msg = txt.slice(0, 200);
  try { msg = JSON.parse(txt)?.error?.message || msg; } catch { /* */ }
  if (res.status === 404) msg = "pasta ou arquivo não encontrado (confira se foi compartilhado com a conta de serviço)";
  throw new Error(`Google Drive (${oque}): ${msg || `HTTP ${res.status}`}`);
}

/** Arquivos (não pastas) da pasta, mais recentes primeiro. */
export async function listarArquivosPasta(pastaId: string, limite = 200): Promise<ArquivoDrive[]> {
  const out: ArquivoDrive[] = [];
  let pagina: string | undefined;
  do {
    const params = new URLSearchParams({
      q: `'${pastaId.replace(/'/g, "\\'")}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
      fields: "nextPageToken, files(id,name,mimeType,createdTime,modifiedTime,webViewLink)",
      pageSize: "100",
      orderBy: "createdTime desc",
      includeItemsFromAllDrives: "true",
      supportsAllDrives: "true",
    });
    if (pagina) params.set("pageToken", pagina);
    const res = await driveFetch(`/drive/v3/files?${params}`);
    if (!res.ok) await erroDrive(res, "listar pasta");
    const j: any = await res.json();
    out.push(...((j?.files ?? []) as ArquivoDrive[]));
    pagina = j?.nextPageToken;
  } while (pagina && out.length < limite);
  return out.slice(0, limite);
}

/** Arquivos da pasta e das subpastas até `profundidade` níveis abaixo (pasta = caminho relativo, "" na própria). */
export async function listarArquivosArvore(pastaId: string, profundidade = 2, limite = 300): Promise<(ArquivoDrive & { pasta: string; size?: string })[]> {
  const out: (ArquivoDrive & { pasta: string; size?: string })[] = [];
  const fila: { id: string; caminho: string; nivel: number }[] = [{ id: pastaId, caminho: "", nivel: 0 }];
  while (fila.length && out.length < limite) {
    const atual = fila.shift()!;
    let pagina: string | undefined;
    do {
      const params = new URLSearchParams({
        q: `'${atual.id.replace(/'/g, "\\'")}' in parents and trashed = false`,
        fields: "nextPageToken, files(id,name,mimeType,size,modifiedTime)",
        pageSize: "200", orderBy: "name", includeItemsFromAllDrives: "true", supportsAllDrives: "true",
      });
      if (pagina) params.set("pageToken", pagina);
      const res = await driveFetch(`/drive/v3/files?${params}`);
      if (!res.ok) await erroDrive(res, "listar arquivos");
      const j: any = await res.json();
      for (const f of (j?.files ?? []) as any[]) {
        if (f.mimeType === "application/vnd.google-apps.folder") {
          if (atual.nivel < profundidade) fila.push({ id: f.id, caminho: atual.caminho ? `${atual.caminho} / ${f.name}` : f.name, nivel: atual.nivel + 1 });
        } else out.push({ ...f, pasta: atual.caminho });
      }
      pagina = j?.nextPageToken;
    } while (pagina && out.length < limite);
  }
  return out.slice(0, limite);
}

/** Arquivo do Drive pela conta de serviço: o conteúdo (Docs/Planilhas/Apresentações viram PDF) e os dados para servir. */
export async function baixarArquivoDrive(id: string, range?: string | null): Promise<{ corpo: ReadableStream<Uint8Array> | null; tipo: string; nome: string; tamanho: string | null; status: number; faixa: string | null }> {
  const meta = await driveFetch(`/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size&supportsAllDrives=true`);
  if (!meta.ok) await erroDrive(meta, "abrir arquivo");
  const m: any = await meta.json();
  const nativo = String(m.mimeType ?? "").startsWith("application/vnd.google-apps.");
  // Pedaço do arquivo (Range): o vídeo começa a tocar e dá para avançar sem baixar tudo.
  const pedaco = !nativo && range && /^bytes=\d*-\d*$/.test(range) ? range : null;
  const res = nativo
    ? await driveFetch(`/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=application/pdf`)
    : await driveFetch(`/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, pedaco ? { Range: pedaco } : undefined);
  if (!res.ok) await erroDrive(res, "baixar arquivo");
  return {
    corpo: res.body,
    tipo: nativo ? "application/pdf" : (res.headers.get("content-type") || m.mimeType || "application/octet-stream"),
    nome: nativo ? `${m.name}.pdf` : String(m.name ?? "arquivo"),
    tamanho: nativo ? null : res.headers.get("content-length"),
    status: res.status === 206 ? 206 : 200,
    faixa: res.status === 206 ? res.headers.get("content-range") : null,
  };
}

/** Todas as subpastas (em qualquer nível) de uma pasta, com o pai de cada uma. */
export async function listarSubpastas(raizId: string, limite = 3000): Promise<{ id: string; parentId: string | null; nome: string }[]> {
  const out: { id: string; parentId: string | null; nome: string }[] = [];
  const fila = [raizId];
  while (fila.length && out.length < limite) {
    const pai = fila.shift()!;
    let pagina: string | undefined;
    do {
      const params = new URLSearchParams({
        q: `'${pai.replace(/'/g, "\\'")}' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder'`,
        fields: "nextPageToken, files(id,name)",
        pageSize: "200",
        includeItemsFromAllDrives: "true",
        supportsAllDrives: "true",
      });
      if (pagina) params.set("pageToken", pagina);
      const res = await driveFetch(`/drive/v3/files?${params}`);
      if (!res.ok) await erroDrive(res, "listar subpastas");
      const j: any = await res.json();
      for (const f of (j?.files ?? []) as { id: string; name: string }[]) {
        out.push({ id: f.id, parentId: pai, nome: f.name });
        fila.push(f.id);
      }
      pagina = j?.nextPageToken;
    } while (pagina);
  }
  return out;
}

/** Confere se a pasta existe e é acessível; devolve o nome. */
export async function nomeDaPasta(pastaId: string): Promise<string> {
  const res = await driveFetch(`/drive/v3/files/${encodeURIComponent(pastaId)}?fields=id,name,mimeType&supportsAllDrives=true`);
  if (!res.ok) await erroDrive(res, "abrir pasta");
  const j: any = await res.json();
  if (j?.mimeType !== "application/vnd.google-apps.folder") throw new Error("O link informado não é de uma pasta do Drive.");
  return String(j.name || "");
}

/** Texto do arquivo (Google Docs exportado como texto; .txt/.md lidos direto). null = formato que não dá para ler. */
export async function textoDoArquivo(arq: ArquivoDrive, maxChars = 120_000): Promise<string | null> {
  let caminho: string;
  if (arq.mimeType === "application/vnd.google-apps.document") {
    caminho = `/drive/v3/files/${arq.id}/export?mimeType=${encodeURIComponent("text/plain")}`;
  } else if (arq.mimeType.startsWith("text/") || arq.mimeType.includes("json")) {
    caminho = `/drive/v3/files/${arq.id}?alt=media&supportsAllDrives=true`;
  } else {
    return null;
  }
  const res = await driveFetch(caminho);
  if (!res.ok) await erroDrive(res, "ler arquivo");
  return (await res.text()).slice(0, maxChars);
}

/** Salva (ou apaga, com "") a chave da conta de serviço. Quem chama já conferiu que é admin. */
export async function salvarContaServico(json: string, userId: string): Promise<{ email: string | null }> {
  const db = await adminDb();
  if (!json.trim()) {
    await db.from("integracoes_segredos").delete().eq("chave", CHAVE);
    limparCacheDriveLeitura();
    return { email: null };
  }
  const conta = lerContaServico(json);
  if (!conta) throw new Error("Esse não parece o arquivo JSON da chave da conta de serviço: ele deve começar com {\"type\": \"service_account\" e ter client_email e private_key.");
  // Confere com o Google antes de gravar, para não ficar salva uma chave que não funciona.
  token = null;
  await tokenContaServico(conta);
  const { error } = await db.from("integracoes_segredos").upsert({ chave: CHAVE, valor: limparJsonColado(json), updated_by: userId, updated_at: new Date().toISOString() });
  if (error) throw new Error(`Não foi possível salvar: ${error.message}`);
  limparCacheDriveLeitura();
  return { email: conta.client_email };
}

/** Pai(s) de um arquivo/pasta (guardado por chamada para subir a árvore). */
async function paisDe(id: string, memo: Map<string, string[]>): Promise<string[]> {
  const ja = memo.get(id);
  if (ja) return ja;
  const res = await driveFetch(`/drive/v3/files/${encodeURIComponent(id)}?fields=id,parents&supportsAllDrives=true`);
  if (!res.ok) { memo.set(id, []); return []; }
  const j: any = await res.json();
  const pais = Array.isArray(j?.parents) ? (j.parents as string[]) : [];
  memo.set(id, pais);
  return pais;
}

/** O arquivo está dentro da pasta `raizId` (em qualquer nível, até 10 acima)? */
export async function arquivoDentroDaPasta(fileId: string, raizId: string, memo = new Map<string, string[]>()): Promise<boolean> {
  let nivel = [fileId];
  const vistos = new Set<string>();
  for (let i = 0; i < 10 && nivel.length; i++) {
    const prox: string[] = [];
    for (const id of nivel) {
      for (const p of await paisDe(id, memo)) {
        if (p === raizId) return true;
        if (!vistos.has(p)) { vistos.add(p); prox.push(p); }
      }
    }
    nivel = prox;
  }
  return false;
}

/** Dados de um arquivo do Drive (nome e tipo), ou null se a conta de serviço não o enxerga. */
export async function dadosArquivoDrive(id: string): Promise<{ id: string; nome: string; tipo: string } | null> {
  const res = await driveFetch(`/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,trashed&supportsAllDrives=true`);
  if (!res.ok) return null;
  const j: any = await res.json();
  if (!j?.id || j.trashed) return null;
  return { id: j.id, nome: j.name ?? "", tipo: j.mimeType ?? "" };
}

/** Tipos que o catálogo aceita vincular do Drive: foto, vídeo e PDF (para a foto do catálogo, só imagem). */
export type TipoArquivoDrive = "foto" | "midia";
const FILTRO_TIPO: Record<TipoArquivoDrive, string> = {
  foto: "mimeType contains 'image/'",
  midia: "(mimeType contains 'image/' or mimeType contains 'video/' or mimeType = 'application/pdf')",
};
const aceita = (tipo: TipoArquivoDrive, mime: string) =>
  mime.startsWith("image/") || (tipo === "midia" && (mime.startsWith("video/") || mime === "application/pdf"));

export type ItemDrive = { id: string; nome: string; tipo: string; tamanho: number | null; pasta: boolean };

/** Caminho da pasta até a raiz (raiz primeiro), ou null se a pasta não estiver dentro da raiz. */
export async function caminhoAteRaiz(pastaId: string, raizId: string): Promise<{ id: string; nome: string }[] | null> {
  const out: { id: string; nome: string }[] = [];
  let atual = pastaId;
  for (let i = 0; i < 12; i++) {
    const res = await driveFetch(`/drive/v3/files/${encodeURIComponent(atual)}?fields=id,name,parents,mimeType&supportsAllDrives=true`);
    if (!res.ok) return null;
    const j: any = await res.json();
    out.unshift({ id: j.id, nome: j.name ?? "" });
    if (j.id === raizId) return out;
    const pai = Array.isArray(j.parents) ? j.parents[0] : null;
    if (!pai) return null;
    atual = pai;
  }
  return null;
}

/** Subpastas e arquivos (do tipo pedido) de uma pasta, pastas primeiro e por nome. */
export async function listarPastaDrive(pastaId: string, tipo: TipoArquivoDrive, limite = 500): Promise<ItemDrive[]> {
  const out: ItemDrive[] = [];
  let pagina: string | undefined;
  do {
    const params = new URLSearchParams({
      q: `'${pastaId.replace(/'/g, "\\'")}' in parents and trashed = false and (mimeType = 'application/vnd.google-apps.folder' or ${FILTRO_TIPO[tipo]})`,
      fields: "nextPageToken, files(id,name,mimeType,size)",
      pageSize: "200", orderBy: "folder,name", includeItemsFromAllDrives: "true", supportsAllDrives: "true",
    });
    if (pagina) params.set("pageToken", pagina);
    const res = await driveFetch(`/drive/v3/files?${params}`);
    if (!res.ok) await erroDrive(res, "abrir pasta");
    const j: any = await res.json();
    for (const f of (j?.files ?? []) as any[]) {
      const ehPasta = f.mimeType === "application/vnd.google-apps.folder";
      if (ehPasta || aceita(tipo, f.mimeType)) out.push({ id: f.id, nome: f.name, tipo: f.mimeType, tamanho: f.size ? Number(f.size) : null, pasta: ehPasta });
    }
    pagina = j?.nextPageToken;
  } while (pagina && out.length < limite);
  return out.slice(0, limite);
}

/** Arquivos (do tipo pedido) com o termo no nome, só os que estão dentro de `raizId`. */
export async function buscarArquivosDrive(raizId: string, termo: string, tipo: TipoArquivoDrive, limite = 60): Promise<ItemDrive[]> {
  const t = termo.trim().slice(0, 80);
  if (t.length < 2) return [];
  const params = new URLSearchParams({
    q: `name contains '${t.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}' and trashed = false and ${FILTRO_TIPO[tipo]}`,
    fields: "files(id,name,mimeType,size)",
    pageSize: "100", orderBy: "name", includeItemsFromAllDrives: "true", supportsAllDrives: "true",
  });
  const res = await driveFetch(`/drive/v3/files?${params}`);
  if (!res.ok) await erroDrive(res, "buscar arquivos");
  const j: any = await res.json();
  const memo = new Map<string, string[]>();
  const out: ItemDrive[] = [];
  for (const f of (j?.files ?? []) as any[]) {
    if (out.length >= limite) break;
    if (await arquivoDentroDaPasta(f.id, raizId, memo)) out.push({ id: f.id, nome: f.name, tipo: f.mimeType, tamanho: f.size ? Number(f.size) : null, pasta: false });
  }
  return out;
}
