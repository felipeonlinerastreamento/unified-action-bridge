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

async function copiarArquivo(bucket: string, caminho: string, destino: { url: string; chave: string }) {
  const { data, error } = await supabaseAdmin.storage.from(bucket).download(caminho);
  if (error || !data) throw new Error(`baixar: ${error?.message || "vazio"}`);
  const corpo = await data.arrayBuffer();
  const res = await fetch(`${destino.url}/storage/v1/object/${encodeURIComponent(bucket)}/${caminhoNaUrl(caminho)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${destino.chave}`,
      apikey: destino.chave,
      "x-upsert": "true",
      "Content-Type": data.type || "application/octet-stream",
    },
    body: corpo,
  });
  if (!res.ok) throw new Error(`enviar HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return corpo.byteLength;
}

/**
 * Copia até `limite` arquivos (ou até acabar o tempo) a partir do cursor.
 * Sem cursor, começa do primeiro bucket.
 */
export async function rodadaCopiaStorage(
  cursorEntrada: CursorCopia | null,
  limite = 20,
  tempoMs = 20000,
): Promise<ResultadoCopia> {
  const destino = novoSupabase();
  if (!destino.chave) throw new Error("NOVO_SUPABASE_SERVICE_ROLE_KEY não configurada");
  const inicio = Date.now();
  let cursor = cursorEntrada ?? cursorInicial(await listarBuckets());
  const r: ResultadoCopia = { ok: true, cursor, copiados: 0, bytes: 0, pastas: 0, erros: [], bucket: null, pasta: null };

  while (cursor && r.copiados < limite && Date.now() - inicio < tempoMs) {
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
        try {
          r.bytes += await copiarArquivo(bucket, caminho, destino);
          r.copiados++;
        } catch (e) {
          r.erros.push(`${bucket}/${caminho}: ${e instanceof Error ? e.message : String(e)}`);
          r.copiados++;
        }
      }
      tratados++;
    }
    cursor = avancar(cursor, tratados, tratados === itens.length, itens.length === PAGINA, novasPastas);
  }
  r.cursor = cursor;
  return r;
}
