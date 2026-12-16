import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function listFrom(res: any): any[] {
  if (Array.isArray(res)) return res;
  return res?.Items ?? res?.items ?? res?.Data ?? res?.data ?? [];
}

export const vincularPlaca = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      codigo: z.string().min(1).max(50),
      placa: z.string().min(5).max(12),
      operacao: z.enum(["vincular", "desvincular"]),
      secundario: z.boolean().default(false),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    const { vincularPlacaCore } = await import("@/lib/estoque-vinculos.server");
    return vincularPlacaCore(context.supabase, context.userId, data);
  });

/**
 * Desvincula o chip de um equipamento no GSystem (PUT /equipamentos/{Codigo} com Chip = null),
 * atualiza o espelho local e registra no histórico de vínculos.
 */
export const desvincularChip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ codigo: z.string().min(1).max(50) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");

    const { data: eq } = await supabase
      .from("gsystem_equipamentos")
      .select("codigo, serie, equipamento, raw")
      .eq("codigo", Number(data.codigo))
      .maybeSingle();
    if (!eq) throw new Error("Equipamento não encontrado no espelho do GSystem.");
    const raw = (eq.raw ?? {}) as any;
    if (!raw.Chip || !String(raw.Chip).trim()) throw new Error("Este equipamento não tem chip vinculado.");
    if (String(raw.Status ?? "").toLowerCase().includes("vincul")) {
      throw new Error("Equipamento está instalado em um veículo. Desvincule da placa antes de retirar o chip.");
    }
    const { data: prof } = await supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle();
    const log = {
      operacao: "desvincular_chip",
      equipamento_codigo: data.codigo,
      equipamento_serie: String(eq.equipamento ?? eq.serie ?? ""),
      equipamento_modelo: raw.Modelo ?? null,
      chip: String(raw.Chip),
      placa: null,
      user_id: userId,
      user_name: prof?.name ?? null,
    };

    try {
      const url = `/equipamentos/${encodeURIComponent(data.codigo)}`;
      const lerDetalhe = async () => {
        const atual = await gsystemApiFetch(url, "GET");
        return (atual && typeof atual === "object" && !Array.isArray(atual) ? (atual.Data ?? atual.data ?? atual) : null) as Record<string, unknown> | null;
      };
      const base = (await lerDetalhe()) ?? raw;
      // Limpa o Chip e os campos de chave do chip (ChipKey/ChipCodigo...), e confere no GSystem que saiu.
      const semChip = { ...base, ...Object.fromEntries(Object.keys(base).filter((k) => /^chip/i.test(k)).map((k) => [k, null])), Chip: null };
      await gsystemApiFetch(url, "PUT", semChip);
      const { chipsDoDetalhe } = await import("@/lib/gsystem-chips");
      const restante = chipsDoDetalhe(await lerDetalhe());
      if (restante.length) throw new Error(`O GSystem não retirou o chip do equipamento (continua: ${restante.join(" | ")}).`);
      // Estoque › Chips: o chip volta a ficar sem equipamento.
      const iccidAntigo = String(raw.Chip).match(/\d{15,22}/)?.[0];
      await (supabaseAdmin as any).from("estoque_chips").update({ equipamento_codigo: null, status: "Sem Equipamento", updated_at: new Date().toISOString() })
        .or(`equipamento_codigo.eq.${Number(data.codigo)}${iccidAntigo ? `,iccid.eq.${iccidAntigo}` : ""}`);

      const newRaw = { ...raw, Chip: null, Status: "Sem_Chip" };
      await supabaseAdmin.from("gsystem_equipamentos").update({ raw: newRaw }).eq("codigo", Number(data.codigo));
      await supabaseAdmin.from("gsystem_vinculos_historico").insert({ ...log, sucesso: true });
      return { ok: true };
    } catch (err: any) {
      const msg = String(err?.message ?? err).slice(0, 500);
      await supabaseAdmin.from("gsystem_vinculos_historico").insert({ ...log, sucesso: false, erro: msg });
      throw new Error(msg);
    }
  });

/**
 * Vincula um chip a um equipamento sem chip no GSystem (PUT /equipamentos/{Codigo} com Chip = número),
 * atualiza o espelho local e registra no histórico de vínculos.
 */
export const vincularChip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ codigo: z.string().min(1).max(50), chip: z.string().min(8).max(30) }).parse)
  .handler(async ({ data, context }) => {
    const { vincularChipCore } = await import("@/lib/estoque-vinculos.server");
    return vincularChipCore(context.supabase, context.userId, data);
  });

/**
 * Mapa equipamento → placa, lido dos veículos do GSystem (o cadastro de equipamento não traz a placa).
 * Percorre a paginação (Limit/Cursor) quando a API devolve { Items, Pagination }.
 */
export const mapaPlacasEquipamentos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
    const out: { equip: string; placa: string; cliente: string | null; secundario: boolean }[] = [];
    let cursor: string | undefined;
    let first = true;
    for (let page = 0; page < 200; page++) {
      const qs = new URLSearchParams({ Limit: "100" });
      if (cursor) qs.set("Cursor", cursor);
      let res: any;
      try {
        res = await gsystemApiFetch(`/veiculos?${qs.toString()}`);
      } catch (e) {
        if (first) res = await gsystemApiFetch("/veiculos");
        else throw e;
      }
      first = false;
      const list = listFrom(res);
      for (const v of list) {
        const placa = String(v?.Placa ?? "").trim();
        if (!placa) continue;
        const cliente = v?.Cliente ? (typeof v.Cliente === "object" ? String(v.Cliente.DisplayName ?? v.Cliente.Nome ?? "") : String(v.Cliente)) : null;
        for (const [field, sec] of [["Equipamento", false], ["EquipamentoSecundario", true]] as const) {
          const e = v?.[field];
          if (!e) continue;
          const ids = typeof e === "object"
            ? [e.Codigo, e.Equipamento, e.Serie, e.DisplayName]
            : [e];
          for (const id of ids) {
            const k = String(id ?? "").trim();
            if (k) out.push({ equip: k, placa, cliente, secundario: sec });
          }
        }
      }
      cursor = Array.isArray(res) ? undefined : (res?.Pagination?.NextCursor ?? res?.pagination?.nextCursor ?? undefined);
      if (!cursor || list.length === 0) break;
    }
    return out;
  });
