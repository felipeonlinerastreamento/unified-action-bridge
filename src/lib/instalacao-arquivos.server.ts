// Arquivos dos catálogos (Aplicações › Catálogo): os da pasta do Google Drive e os anexados no sistema.
// Os do Drive abrem pelo próprio Gestão (conta de serviço), com um link assinado que vale 6 h; assim abrem para
// quem não tem acesso à pasta no Drive (equipe e app do técnico). O link só é gerado para arquivo que está
// dentro da pasta do catálogo.
import { createHmac, timingSafeEqual } from "node:crypto";
import { DOMINIO_PUBLICO } from "@/lib/public-url";

const BUCKET = "instalacao";
const VALIDADE_S = 6 * 3600;

export type ArquivoCatalogo = {
  id: string;
  origem: "drive" | "sistema";
  nome: string;
  tipo: string | null;
  tamanho: number | null;
  pasta: string;
  url: string;
  /** Destaque do catálogo (padrão de instalação): a foto do catálogo e o que a equipe anexou ou vinculou no Gestão. */
  destaque?: boolean;
};

/** Observação de um arquivo (migração 0183), da equipe ou de um técnico pelo app. */
export type ObservacaoArquivo = { id: string; arquivo_id: string; texto: string; autor: string | null; em: string; padrao?: boolean };

async function adminDb(): Promise<any> {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

function segredo(): string {
  const s = process.env.INSTALACAO_LINK_SEGREDO || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!s) throw new Error("Servidor sem segredo para assinar os links dos arquivos.");
  return s;
}

function assinatura(fileId: string, expira: number): string {
  return createHmac("sha256", segredo()).update(`instalacao-drive:${fileId}:${expira}`).digest("hex").slice(0, 40);
}

export function linkArquivoDrive(fileId: string, agora = Date.now()): string {
  const e = Math.floor(agora / 1000) + VALIDADE_S;
  return `${DOMINIO_PUBLICO}/api/public/instalacao-arquivo?f=${encodeURIComponent(fileId)}&e=${e}&t=${assinatura(fileId, e)}`;
}

export function linkConfere(fileId: string, expira: string | null, t: string | null, agora = Date.now()): boolean {
  const e = Number(expira);
  if (!fileId || !t || !Number.isFinite(e) || e * 1000 < agora) return false;
  const esperado = Buffer.from(assinatura(fileId, e));
  const veio = Buffer.from(t);
  return esperado.length === veio.length && timingSafeEqual(esperado, veio);
}

const cacheDrive = new Map<string, { em: number; arquivos: Omit<ArquivoCatalogo, "url">[] }>();

/** Arquivos de um catálogo: da pasta do Drive (até 2 níveis de subpasta, guardado 5 min) e os anexos do sistema. */
export async function arquivosDoCatalogo(catalogoId: string): Promise<{ arquivos: ArquivoCatalogo[]; avisoDrive: string | null; observacoes: ObservacaoArquivo[] }> {
  const db = await adminDb();
  const { data: c, error } = await db.from("instalacao_catalogos").select("id, drive_id, foto_path, foto_drive_id").eq("id", catalogoId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) throw new Error("Catálogo não encontrado.");
  const arquivos: ArquivoCatalogo[] = [];
  let avisoDrive: string | null = null;
  // A foto do catálogo (campo Foto no Gestão) também vai para o app, como primeiro arquivo.
  if (c.foto_path) {
    const { data: s } = await db.storage.from(BUCKET).createSignedUrl(c.foto_path, VALIDADE_S);
    const ext = (c.foto_path.split(".").pop() ?? "jpg").toLowerCase();
    const tipo = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "heic" || ext === "heif" ? "image/heic" : "image/jpeg";
    if (s?.signedUrl) arquivos.push({ id: `foto:${c.id}`, origem: "sistema", nome: "Foto do catálogo", tipo, tamanho: null, pasta: "", url: s.signedUrl, destaque: true });
  } else if (c.foto_drive_id) {
    // Foto escolhida no Google Drive (migração 0187): abre pelo Gestão, como os outros arquivos do Drive.
    arquivos.push({ id: `foto:${c.id}`, origem: "drive", nome: "Foto do catálogo", tipo: "image/jpeg", tamanho: null, pasta: "", url: linkArquivoDrive(c.foto_drive_id), destaque: true });
  }
  if (c.drive_id) {
    try {
      let lista = cacheDrive.get(c.drive_id);
      if (!lista || Date.now() - lista.em > 5 * 60_000) {
        const { listarArquivosArvore } = await import("@/lib/google-drive-leitura.server");
        const brutos = await listarArquivosArvore(c.drive_id, 2, 300);
        lista = {
          em: Date.now(),
          arquivos: brutos.map((f) => ({
            id: f.id, origem: "drive" as const, nome: f.name,
            tipo: f.mimeType.startsWith("application/vnd.google-apps.") ? "application/pdf" : f.mimeType,
            tamanho: f.size ? Number(f.size) : null, pasta: f.pasta,
          })),
        };
        cacheDrive.set(c.drive_id, lista);
      }
      for (const f of lista.arquivos) arquivos.push({ ...f, url: linkArquivoDrive(f.id) });
    } catch (e) {
      avisoDrive = e instanceof Error ? e.message : String(e);
    }
  }
  const { data: anexos } = await db.from("instalacao_anexos").select("id, nome, path, tamanho, tipo, enviado_por, drive_file_id").eq("catalogo_id", catalogoId).order("created_at");
  const jaDoDrive = new Set(arquivos.filter((x) => x.origem === "drive").map((x) => x.id));
  for (const a of (anexos ?? []) as any[]) {
    if (a.drive_file_id) {
      // Vinculado do Drive (migração 0188): abre pelo Gestão; se já veio da pasta do catálogo, não repete,
      // mas marca aquele como destaque, porque a equipe escolheu este arquivo para o catálogo.
      if (jaDoDrive.has(a.drive_file_id)) {
        for (const x of arquivos) if (x.origem === "drive" && x.id === a.drive_file_id) x.destaque = true;
        continue;
      }
      arquivos.push({ id: a.id, origem: "drive", nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, pasta: "Vinculado do Drive", url: linkArquivoDrive(a.drive_file_id), destaque: true });
      continue;
    }
    const { data: s } = await db.storage.from(BUCKET).createSignedUrl(a.path, VALIDADE_S);
    // Anexado pela equipe no Gestão = destaque; enviado por técnico pelo app = não.
    if (s?.signedUrl) arquivos.push({ id: a.id, origem: "sistema", nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, pasta: a.enviado_por ? `Enviado por ${a.enviado_por}` : "", url: s.signedUrl, destaque: !a.enviado_por });
  }
  const { data: obs, error: erroObs } = await db.from("instalacao_observacoes")
    .select("id, arquivo_id, texto, autor_nome, created_at, padrao").eq("catalogo_id", catalogoId).order("created_at");
  if (erroObs) console.error("[instalacao-observacoes]", erroObs.message);
  const observacoes = ((obs ?? []) as any[]).map((o) => ({ id: o.id, arquivo_id: o.arquivo_id, texto: o.texto, autor: o.autor_nome, em: o.created_at, padrao: !!o.padrao }));
  // Arquivo com observação marcada como padrão vem primeiro.
  const comPadrao = new Set(observacoes.filter((o) => o.padrao).map((o) => o.arquivo_id));
  // Destaques primeiro (foto do catálogo antes), depois os com observação padrão, depois o resto.
  arquivos.sort((a, b) => Number(!!b.destaque) - Number(!!a.destaque) || Number(comPadrao.has(b.id)) - Number(comPadrao.has(a.id)));
  return { arquivos, avisoDrive, observacoes };
}

// ---------------------------------------------------------------- Envio pelo app do técnico

/** Cria o catálogo enviado pelo app do técnico (ativo, origem app). */
export async function criarCatalogoDoApp(b: Record<string, unknown>): Promise<{ id: string; existente: boolean; titulo: string }> {
  const { catalogoDoApp, catalogoExistente } = await import("@/lib/instalacao");
  const r = catalogoDoApp(b);
  if (r.erro || !r.catalogo) throw new Error(r.erro ?? "Dados inválidos.");
  const enviadoPor = typeof b.tecnico === "string" ? b.tecnico.trim().slice(0, 120) || null : null;
  const db = await adminDb();
  // Mesmo tipo, marca e modelo: as fotos e vídeos entram no catálogo que já existe (não cria outro).
  const { data: lista } = await db.from("instalacao_catalogos")
    .select("id, tipo, maquina_marca, maquina_modelo, fabricante, modelo, ativo, padrao, titulo").eq("tipo", r.catalogo.tipo).eq("ativo", true).limit(5000);
  const igual = catalogoExistente((lista ?? []) as any[], r.catalogo) as any;
  if (igual) return { id: igual.id, existente: true, titulo: igual.titulo };
  const { data, error } = await db.from("instalacao_catalogos")
    .insert({ ...r.catalogo, origem: "app", enviado_por: enviadoPor, created_by: null }).select("id").single();
  if (error) throw new Error(error.message);
  return { id: data.id, existente: false, titulo: r.catalogo.titulo };
}

/** Observação escrita pelo técnico no app, em um arquivo que está no catálogo. */
export async function observarArquivoApp(catalogoId: string, arquivoId: string, texto: unknown, tecnico: string | null): Promise<{ id: string }> {
  const { textoObservacao } = await import("@/lib/instalacao");
  const r = textoObservacao(texto);
  if (r.erro) throw new Error(r.erro);
  const { arquivos } = await arquivosDoCatalogo(catalogoId);
  const arquivo = arquivos.find((a) => a.id === arquivoId);
  if (!arquivo) throw new Error("Arquivo não encontrado neste catálogo.");
  const db = await adminDb();
  const { data, error } = await db.from("instalacao_observacoes")
    .insert({ catalogo_id: catalogoId, arquivo_id: arquivo.id, arquivo_nome: arquivo.nome, texto: r.texto, origem: "app", autor_nome: tecnico?.trim().slice(0, 120) || null, created_by: null })
    .select("id").single();
  if (error) throw new Error(error.message);
  return { id: data.id };
}

/** Endereço para o app enviar uma foto/vídeo direto ao armazenamento (o arquivo não passa pelo servidor). */
export async function urlEnvioArquivoApp(catalogoId: string, nome: string, tipo: string, tamanho: number): Promise<{ path: string; url: string; token: string }> {
  const { erroArquivoApp, caminhoAnexo } = await import("@/lib/instalacao");
  const erro = erroArquivoApp(tipo, tamanho);
  if (erro) throw new Error(erro);
  const db = await adminDb();
  const { data: c } = await db.from("instalacao_catalogos").select("id").eq("id", catalogoId).maybeSingle();
  if (!c) throw new Error("Catálogo não encontrado.");
  const path = caminhoAnexo("catalogos", catalogoId, nome || "arquivo");
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Não foi possível preparar o envio.");
  return { path, url: data.signedUrl, token: data.token };
}

/** Depois do envio: confere que o arquivo está no armazenamento, na pasta do catálogo, e registra o anexo. */
export async function confirmarArquivoApp(catalogoId: string, path: string, nome: string, tipo: string | null, enviadoPor: string | null = null): Promise<{ id: string }> {
  if (!path.startsWith(`catalogos/${catalogoId}/`) || path.includes("..")) throw new Error("Caminho inválido.");
  const db = await adminDb();
  const pasta = path.slice(0, path.lastIndexOf("/"));
  const arquivo = path.slice(path.lastIndexOf("/") + 1);
  const { data: lista } = await db.storage.from(BUCKET).list(pasta, { search: arquivo, limit: 5 });
  const achado = (lista ?? []).find((f: any) => f.name === arquivo);
  if (!achado) throw new Error("O arquivo não chegou. Envie de novo.");
  const tamanho = Number(achado.metadata?.size) || null;
  const { data, error } = await db.from("instalacao_anexos")
    .insert({ catalogo_id: catalogoId, nome: (nome || arquivo).slice(0, 200), path, tamanho, tipo: tipo || achado.metadata?.mimetype || null, created_by: null, enviado_por: enviadoPor?.slice(0, 120) || null })
    .select("id").single();
  if (error) throw new Error(error.message);
  return { id: data.id };
}
