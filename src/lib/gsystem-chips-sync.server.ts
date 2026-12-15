/**
 * Sincroniza os chips do GSystem (GET /chips, paginado por Cursor, Limit=200) para estoque_chips.
 * Atualiza pelo ICCID: número, status, fornecedor, operadora, APN, valor mensal, empresa e o
 * equipamento informado pelo GSystem. Não mexe em plano, observação e data de ativação (são do Gestão)
 * nem apaga chips que só existem no Gestão. Roda junto da sincronização de equipamentos (de hora em hora).
 * Server-only.
 */
import { gsystemApiFetch } from "@/lib/gsystem-api.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { linhaDoChipGsystem, semIccidRepetido, type ChipGsystem, type LinhaChipSync } from "@/lib/gsystem-chips";

async function buscarPagina(qs: string, tentativas = 4): Promise<any> {
  let ultimo: unknown;
  for (let t = 1; t <= tentativas; t++) {
    try {
      return await gsystemApiFetch(`/chips?${qs}`, "GET");
    } catch (e: any) {
      ultimo = e;
      const m = String(e?.message ?? e).match(/GSystem API error \[(\d+)\]/);
      const status = m ? Number(m[1]) : 0;
      if (![0, 429, 502, 503, 504, 524].includes(status) || t === tentativas) throw e;
      await new Promise((r) => setTimeout(r, Math.min(30000, 2000 * 2 ** (t - 1))));
    }
  }
  throw ultimo;
}

export async function syncGsystemChips(): Promise<{ ok: boolean; itemsCount: number; ignorados: number; error?: string }> {
  const inicio = new Date().toISOString();
  await supabaseAdmin.from("gsystem_sync_status").upsert({ id: "chips", last_started_at: inicio, updated_at: inicio });
  try {
    const linhas: LinhaChipSync[] = [];
    let ignorados = 0;
    let cursor: string | undefined;
    let paginas = 0;
    do {
      const qs = new URLSearchParams({ Limit: "200" });
      if (cursor) qs.set("Cursor", cursor);
      const res: any = await buscarPagina(qs.toString());
      const itens: ChipGsystem[] = Array.isArray(res) ? res : (res?.Items ?? res?.items ?? []);
      cursor = Array.isArray(res) ? undefined : (res?.Pagination?.NextCursor ?? res?.pagination?.nextCursor ?? undefined);
      for (const it of itens) {
        const l = linhaDoChipGsystem(it);
        if (l) linhas.push(l); else ignorados++;
      }
      if (itens.length === 0 || ++paginas > 500) break;
    } while (cursor);

    const agora = new Date().toISOString();
    const unicas = semIccidRepetido(linhas).map((l) => ({ ...l, gsystem_synced_at: agora, updated_at: agora }));
    for (let i = 0; i < unicas.length; i += 500) {
      const { error } = await supabaseAdmin.from("estoque_chips" as any).upsert(unicas.slice(i, i + 500), { onConflict: "iccid" });
      if (error) throw error;
    }
    const fim = new Date().toISOString();
    await supabaseAdmin.from("gsystem_sync_status").upsert({
      id: "chips", last_finished_at: fim, last_success_at: fim, items_count: unicas.length,
      last_error: ignorados ? `${ignorados} chip(s) sem ICCID válido ficaram de fora` : null, updated_at: fim,
    });
    return { ok: true, itemsCount: unicas.length, ignorados };
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    const fim = new Date().toISOString();
    await supabaseAdmin.from("gsystem_sync_status").upsert({ id: "chips", last_finished_at: fim, last_error: msg.slice(0, 500), updated_at: fim });
    return { ok: false, itemsCount: 0, ignorados: 0, error: msg };
  }
}
