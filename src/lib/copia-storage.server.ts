/**
 * Cópia TEMPORÁRIA dos arquivos do Storage do banco atual (Lovable) para o Supabase próprio
 * (migração). Cada chamada copia um lote e devolve o cursor para a próxima; pode ser repetida
 * sem duplicar (o envio sobrescreve). Remover depois da virada.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { avancar, bucketIgnorado, caminhoNaUrl, cursorInicial, ehPasta, juntarCaminho, type CursorCopia } from "@/lib/copia-storage";

const NOVO_URL_PADRAO = "https://vxnjegqyrjpowgakzrsv.supabase.co";
const PAGINA = 1000;

export type ResultadoCopia = {
  ok: boolean;
  cursor: CursorCopia | null;
  copiados: number;
  bytes: number;
  pastas: number;
  erros: string[];
  bucket: string | null;
  pasta: string | null;
  /** Arquivos mais antigos que `desde`, que já tinham sido copiados. */
  ignorados: number;
};

export function novoSupabase() {
  const url = (process.env.NOVO_SUPABASE_URL || NOVO_URL_PADRAO).trim().replace(/\/+$/, "");
  const chave = (process.env.NOVO_SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return { url, chave };
}

async function listarBuckets(): Promise<string[]> {
  const { data, error } = await supabaseAdmin.storage.listBuckets();
  if (error) throw new Error(`listBuckets: ${error.message}`);
  return (data ?? []).map((b) => b.id).sort();
}

const LIMITE_MEMORIA = 8 * 1024 * 1024; // acima disso o arquivo passa por streaming, sem carregar inteiro

function urlDestino(destino: { url: string }, bucket: string, caminho: string) {
  return `${destino.url}/storage/v1/object/${encodeURIComponent(bucket)}/${caminhoNaUrl(caminho)}`;
}

async function copiarArquivo(
  bucket: string,
  caminho: string,
  destino: { url: string; chave: string },
  tamanho = 0,
  mime = "",
) {
  if (tamanho > LIMITE_MEMORIA) return copiarPorStreaming(bucket, caminho, destino, tamanho, mime);
  const { data, error } = await supabaseAdmin.storage.from(bucket).download(caminho);
  if (error || !data) throw new Error(`baixar: ${error?.message || "vazio"}`);
  const corpo = await data.arrayBuffer();
  const res = await fetch(urlDestino(destino, bucket, caminho), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${destino.chave}`,
      apikey: destino.chave,
      "x-upsert": "true",
      "Content-Type": data.type || mime || "application/octet-stream",
    },
    body: corpo,
  });
  if (!res.ok) throw new Error(`enviar HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return corpo.byteLength;
}

/** Arquivos grandes (vídeos): baixa por link assinado e repassa o fluxo direto para o destino. */
async function copiarPorStreaming(
  bucket: string,
  caminho: string,
  destino: { url: string; chave: string },
  tamanho: number,
  mime: string,
) {
  const { data, error } = await supabaseAdmin.storage.from(bucket).createSignedUrl(caminho, 900);
  if (error || !data?.signedUrl) throw new Error(`link assinado: ${error?.message || "vazio"}`);
  const origem = await fetch(data.signedUrl);
  if (!origem.ok || !origem.body) throw new Error(`baixar HTTP ${origem.status}`);
  const res = await fetch(urlDestino(destino, bucket, caminho), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${destino.chave}`,
      apikey: destino.chave,
      "x-upsert": "true",
      "Content-Type": mime || origem.headers.get("content-type") || "application/octet-stream",
      "Content-Length": String(tamanho),
    },
    body: origem.body,
    // @ts-expect-error duplex é exigido pelo fetch do Node para corpo em fluxo; o Cloudflare ignora
    duplex: "half",
  });
  if (!res.ok) throw new Error(`enviar HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return tamanho;
}

/**
 * Copia até `limite` arquivos (ou até acabar o tempo) a partir do cursor.
 * Sem cursor, começa do primeiro bucket.
 */
export async function rodadaCopiaStorage(
  cursorEntrada: CursorCopia | null,
  limite = 20,
  tempoMs = 20000,
  pular = false,
  desde: string | null = null,
): Promise<ResultadoCopia> {
  // Cópia incremental (noite da virada): só arquivos criados ou alterados a partir de `desde`.
  const desdeMs = desde ? Date.parse(desde) : NaN;
  const destino = novoSupabase();
  if (!destino.chave) throw new Error("NOVO_SUPABASE_SERVICE_ROLE_KEY não configurada");
  const inicio = Date.now();
  let cursor = cursorEntrada ?? cursorInicial(await listarBuckets());
  const r: ResultadoCopia = { ok: true, cursor, copiados: 0, bytes: 0, pastas: 0, erros: [], bucket: null, pasta: null, ignorados: 0 };

  // Pedido do script depois de várias quedas seguidas no mesmo ponto: pula o item atual e registra qual foi.
  if (pular && cursor) {
    const { data } = await supabaseAdmin.storage
      .from(cursor.buckets[0])
      .list(cursor.pastas[0], { limit: 1, offset: cursor.offset, sortBy: { column: "name", order: "asc" } });
    const nome = data?.[0]?.name ?? "?";
    r.erros.push(`${cursor.buckets[0]}/${juntarCaminho(cursor.pastas[0], nome)}: PULADO (o servidor caía neste arquivo)`);
    cursor = { ...cursor, offset: cursor.offset + 1 };
  }
  let parar = false;

  while (cursor && !parar && r.copiados < limite && Date.now() - inicio < tempoMs) {
    const bucket = cursor.buckets[0];
    if (bucketIgnorado(bucket)) {
      const resto = cursor.buckets.slice(1);
      cursor = resto.length ? { buckets: resto, pastas: [""], offset: 0 } : null;
      continue;
    }
    const pasta = cursor.pastas[0];
    r.bucket = bucket;
    r.pasta = pasta;
    const { data, error } = await supabaseAdmin.storage
      .from(bucket)
      .list(pasta, { limit: PAGINA, offset: cursor.offset, sortBy: { column: "name", order: "asc" } });
    if (error) {
      r.erros.push(`${bucket}/${pasta}: listar: ${error.message}`);
      cursor = avancar(cursor, 0, true, false, []);
      continue;
    }
    const itens = data ?? [];
    let tratados = 0;
    const novasPastas: string[] = [];
    for (const item of itens) {
      if (r.copiados >= limite || Date.now() - inicio >= tempoMs) break;
      const caminho = juntarCaminho(pasta, item.name);
      if (ehPasta(item as { name: string; id: string | null })) {
        novasPastas.push(caminho);
        r.pastas++;
      } else if (item.name !== ".emptyFolderPlaceholder") {
        const meta = ((item as { metadata?: { size?: number; mimetype?: string } }).metadata ?? {}) as {
          size?: number;
          mimetype?: string;
        };
        const tamanho = Number(meta.size ?? 0);
        if (Number.isFinite(desdeMs)) {
          const it = item as { updated_at?: string; created_at?: string };
          const quando = Date.parse(it.updated_at || it.created_at || "");
          if (Number.isFinite(quando) && quando < desdeMs) {
            r.ignorados++;
            tratados++;
            continue;
          }
        }
        // Arquivo grande vai sozinho numa chamada: se o servidor cair nele, só ele fica para trás.
        if (tamanho > LIMITE_MEMORIA && r.copiados > 0) {
          parar = true;
          break;
        }
        try {
          r.bytes += await copiarArquivo(bucket, caminho, destino, tamanho, meta.mimetype ?? "");
          r.copiados++;
        } catch (e) {
          r.erros.push(`${bucket}/${caminho}: ${e instanceof Error ? e.message : String(e)}`);
          r.copiados++;
        }
        if (tamanho > LIMITE_MEMORIA) {
          tratados++;
          parar = true;
          break;
        }
      }
      tratados++;
    }
    cursor = avancar(cursor, tratados, tratados === itens.length, itens.length === PAGINA, novasPastas);
  }
  r.cursor = cursor;
  return r;
}
