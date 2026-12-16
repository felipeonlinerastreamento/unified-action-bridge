// Vínculos de equipamento com placa e chip no GSystem, usados pelo Estoque e pelas Ações da conversa.
// Gravam no GSystem, atualizam o espelho (gsystem_equipamentos) e registram em gsystem_vinculos_historico.

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePlate, variantesPlaca } from "@/lib/estoque-kpis";

export function listFrom(res: any): any[] {
  if (Array.isArray(res)) return res;
  return res?.Items ?? res?.items ?? res?.Data ?? res?.data ?? [];
}

export async function findVeiculoByPlaca(placa: string, opts: { completarPelaLista?: boolean } = {}) {
  const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
  // Procura a placa como digitada e na outra forma (antiga ↔ Mercosul); a digitada tem preferência.
  const alvos = variantesPlaca(placa);
  if (!alvos.length) return null;
  // A mesma placa pode ter mais de um cadastro (veículo antigo/inativo e o atual): prefere o que tem
  // equipamento e não está inativo; depois a placa como digitada.
  const achar = (list: any[]) => melhorVeiculo(list, alvos);
  let v = achar(listFrom(await gsystemApiFetch(`/veiculos?Placa=${alvos.map(encodeURIComponent).join("+")}`)));
  if (!v) v = achar(listFrom(await gsystemApiFetch(`/veiculos?Busca=${encodeURIComponent(alvos[0])}`)));
  // A consulta filtrada pode vir sem o equipamento: completa pela lista paginada (a mesma do Estoque).
  if (opts.completarPelaLista && (!v || !v.Equipamento)) {
    const daLista = await veiculoNaListaPaginada(alvos);
    if (daLista) v = v ? { ...daLista, ...v, Equipamento: v.Equipamento || daLista.Equipamento, EquipamentoSecundario: v.EquipamentoSecundario || daLista.EquipamentoSecundario } : daLista;
  }
  return v ?? null;
}

/** Entre os cadastros com a placa, o melhor: com equipamento, não inativo, placa como digitada. */
export function melhorVeiculo(lista: any[], alvos: string[]): any | null {
  const nota = (x: any) => {
    const i = alvos.indexOf(normalizePlate(x?.Placa ?? ""));
    if (i < 0) return -1;
    const inativo = /inativ|cancel|exclu|desativ/i.test(String(x?.Status ?? ""));
    return (x?.Equipamento ? 100 : 0) + (inativo ? 0 : 10) + (alvos.length - i);
  };
  let melhor: any = null;
  let n = -1;
  for (const x of lista) {
    const k = nota(x);
    if (k > n) { n = k; melhor = x; }
  }
  return n >= 0 ? melhor : null;
}

/** Percorre a lista de veículos do GSystem (páginas de 100, como o mapa de placas do Estoque) até achar a placa. */
async function veiculoNaListaPaginada(alvos: string[]): Promise<any | null> {
  const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
  let cursor: string | undefined;
  for (let pagina = 0; pagina < 200; pagina++) {
    const qs = new URLSearchParams({ Limit: "100" });
    if (cursor) qs.set("Cursor", cursor);
    const res: any = await gsystemApiFetch(`/veiculos?${qs.toString()}`);
    const lista = listFrom(res);
    const v = melhorVeiculo(lista, alvos);
    if (v?.Equipamento) return v;
    cursor = Array.isArray(res) ? undefined : (res?.Pagination?.NextCursor ?? res?.pagination?.nextCursor ?? undefined);
    if (!cursor || !lista.length) return null;
  }
  return null;
}

export function equipId(e: any): string {
  if (e == null) return "";
  if (typeof e === "object") return String(e.Equipamento ?? e.Serie ?? e.DisplayName ?? e.Codigo ?? "");
  return String(e);
}


/**
 * Corpo do PUT /veiculos/{key} do GSystem (VeiculoAtualizacao): Tipo, Placa, Marca, Modelo, Cor, anos, Renavam e
 * Chassi do veículo atual; Plano e Periodicidade obrigatórios e null; Cliente, vencimento e mensalidade não vão
 * (não podem ser alterados). Mandar o veículo inteiro como veio da consulta dava erro 500.
 */
export function corpoAtualizacaoVeiculo(v: any, extra: Record<string, unknown>) {
  const texto = (x: any) => (x == null ? null : typeof x === "object" ? String(x.DisplayName ?? x.Nome ?? x.Codigo ?? "") || null : String(x));
  const ano = (x: any) => (x == null || x === "" ? null : Number(x));
  return {
    Tipo: texto(v.Tipo),
    Placa: v.Placa ?? null,
    Marca: texto(v.Marca),
    Modelo: texto(v.Modelo),
    Cor: texto(v.Cor),
    AnoFabricacao: ano(v.AnoFabricacao),
    AnoModelo: ano(v.AnoModelo),
    Renavam: v.Renavam ?? null,
    Chassi: v.Chassi ?? null,
    Plano: null,
    Periodicidade: null,
    ...extra,
  };
}

export async function vincularPlacaCore(
  supabase: SupabaseClient<any>,
  userId: string,
  data: { codigo: string; placa: string; operacao: "vincular" | "desvincular"; secundario?: boolean },
) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");

    const { data: eq } = await supabase
      .from("gsystem_equipamentos")
      .select("codigo, serie, equipamento, raw")
      .eq("codigo", Number(data.codigo))
      .maybeSingle();
    if (!eq) throw new Error("Equipamento não encontrado no espelho do GSystem.");
    const raw = (eq.raw ?? {}) as any;
    const serie = String(eq.equipamento ?? eq.serie ?? "");
    const { data: prof } = await supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle();

    const field = data.secundario ? "EquipamentoSecundario" : "Equipamento";
    const log = {
      operacao: data.operacao,
      equipamento_codigo: data.codigo,
      equipamento_serie: serie,
      equipamento_modelo: raw.Modelo ?? null,
      chip: raw.Chip ?? null,
      placa: normalizePlate(data.placa),
      user_id: userId,
      user_name: prof?.name ?? null,
    };

    try {
      const v = await findVeiculoByPlaca(data.placa);
      if (!v) throw new Error(`Placa ${data.placa} não encontrada no GSystem.`);
      const vKey = String(v.Codigo ?? v.Key ?? v.Id);
      if (data.operacao === "vincular") {
        const atual = equipId(v[field]);
        if (atual && atual !== serie) throw new Error(`A placa já possui o equipamento ${atual}. Desvincule antes.`);
      } else if (equipId(v[field]) !== serie) {
        throw new Error("Este equipamento não está vinculado a essa placa no GSystem.");
      }
      const body = corpoAtualizacaoVeiculo(v, { [field]: data.operacao === "vincular" ? serie : null });
      await gsystemApiFetch(`/veiculos/${encodeURIComponent(vKey)}`, "PUT", body);
      // A API não documenta o campo do equipamento no PUT: confere se gravou de fato.
      const depois = await findVeiculoByPlaca(data.placa);
      const agora = depois ? equipId(depois[field]) : "";
      if (data.operacao === "vincular" ? agora !== serie : agora === serie) {
        throw new Error(`O GSystem aceitou a alteração do veículo, mas o equipamento não ficou ${data.operacao === "vincular" ? "vinculado" : "desvinculado"}. Faça o vínculo no GSystem e avise o suporte do Gestão.`);
      }

      const newRaw = { ...raw, Status: data.operacao === "vincular" ? "Vinculado" : (raw.Chip ? "Disponível" : "Sem_Chip"), Placa: data.operacao === "vincular" ? log.placa : null };
      await supabaseAdmin.from("gsystem_equipamentos").update({ raw: newRaw }).eq("codigo", Number(data.codigo));
      await supabaseAdmin.from("gsystem_vinculos_historico").insert({ ...log, veiculo_codigo: vKey, sucesso: true });
      return { ok: true };
    } catch (err: any) {
      const msg = String(err?.message ?? err).slice(0, 500);
      await supabaseAdmin.from("gsystem_vinculos_historico").insert({ ...log, sucesso: false, erro: msg });
      throw new Error(msg);
    }
  }

/** Vincula um chip ao equipamento. Com `substituir`, troca o chip atual (o antigo volta livre em Estoque › Chips). */
export async function vincularChipCore(
  supabase: SupabaseClient<any>,
  userId: string,
  data: { codigo: string; chip: string; substituir?: boolean },
  opts: { replicacao?: boolean } = {},
) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");

    let chip = data.chip.replace(/\D/g, "");
    if (chip.length < 8) throw new Error("Número do chip inválido.");
    const { data: eq } = await supabase
      .from("gsystem_equipamentos")
      .select("codigo, serie, equipamento, raw")
      .eq("codigo", Number(data.codigo))
      .maybeSingle();
    if (!eq) throw new Error("Equipamento não encontrado no espelho do GSystem.");
    const raw = (eq.raw ?? {}) as any;
    const chipAntigo = raw.Chip && String(raw.Chip).trim() ? String(raw.Chip).replace(/\D/g, "") : "";
    if (chipAntigo && !data.substituir) throw new Error(`Este equipamento já tem o chip ${raw.Chip}. Desvincule antes.`);
    if (chipAntigo && chipAntigo === chip) throw new Error("Esse já é o chip do equipamento.");

    // O chip não pode estar em outro equipamento.
    const { data: outros } = await supabase
      .from("gsystem_equipamentos")
      .select("codigo, equipamento, serie")
      .ilike("raw->>Chip", `%${chip.slice(-10)}%`)
      .limit(1);
    const outro = (outros ?? [])[0];
    if (outro && Number(outro.codigo) !== Number(data.codigo)) {
      throw new Error(`O chip já está no equipamento ${outro.equipamento ?? outro.serie ?? outro.codigo}. Desvincule lá primeiro.`);
    }

    const { data: prof } = await supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle();
    const log = {
      operacao: opts.replicacao ? "replicar_chip" : chipAntigo ? "trocar_chip" : "vincular_chip",
      equipamento_codigo: data.codigo,
      equipamento_serie: String(eq.equipamento ?? eq.serie ?? ""),
      equipamento_modelo: raw.Modelo ?? null,
      chip,
      placa: null,
      user_id: userId,
      user_name: opts.replicacao ? `${prof?.name ?? "—"} (reenvio automático ao GSystem)` : prof?.name ?? null,
    };

    try {
      const { tentativasVinculoChip, detalheTemChip, chipsDoDetalhe } = await import("@/lib/gsystem-chips");
      const url = `/equipamentos/${encodeURIComponent(data.codigo)}`;
      const lerDetalhe = async () => {
        const atual = await gsystemApiFetch(url, "GET");
        return (atual && typeof atual === "object" && !Array.isArray(atual) ? (atual.Data ?? atual.data ?? atual) : null) as Record<string, unknown> | null;
      };
      // Código do chip no GSystem (Estoque › Chips, sincronizado do GET /chips), pelo ICCID.
      const { data: cad } = await (supabaseAdmin as any).from("estoque_chips").select("iccid, gsystem_codigo").eq("iccid", chip).maybeSingle();
      const alvo = { iccid: cad?.iccid ?? chip, codigo: cad?.gsystem_codigo != null ? Number(cad.gsystem_codigo) : null };
      log.chip = alvo.iccid;

      const base = (await lerDetalhe()) ?? raw;
      const falhas: string[] = [];
      let gravou = false;
      for (const corpo of tentativasVinculoChip(base, alvo)) {
        try {
          await gsystemApiFetch(url, "PUT", corpo);
        } catch (e: any) {
          falhas.push(String(e?.message ?? e).slice(0, 160));
          continue;
        }
        const depois = await lerDetalhe();
        if (detalheTemChip(depois, alvo)) { gravou = true; break; }
        falhas.push(`PUT aceito, mas o GSystem continuou sem o chip (${chipsDoDetalhe(depois).join(" | ") || "vazio"})`);
      }
      if (!gravou) {
        throw new Error(`O GSystem não gravou o chip ${alvo.iccid} no equipamento ${eq.equipamento ?? eq.serie ?? data.codigo}. ${alvo.codigo == null ? "O chip não está cadastrado no GSystem (Estoque › Chips sem código do GSystem): cadastre o chip no GSystem e tente de novo. " : ""}Detalhe: ${falhas.join(" · ")}`);
      }
      chip = alvo.iccid;
      // Estoque › Chips: marca o chip (pelo ICCID) como vinculado a este equipamento.
      if (chipAntigo && chipAntigo.length >= 15) {
        await (supabaseAdmin as any).from("estoque_chips").update({ equipamento_codigo: null, status: "Disponível", updated_at: new Date().toISOString() }).eq("iccid", chipAntigo);
      }
      if (chip.length >= 15) {
        await (supabaseAdmin as any).from("estoque_chips").update({ equipamento_codigo: Number(data.codigo), status: "Vinculado", updated_at: new Date().toISOString() }).eq("iccid", chip);
      }

      const status = String(raw.Status ?? "").toLowerCase().includes("vincul") ? raw.Status : "Disponível";
      await supabaseAdmin.from("gsystem_equipamentos").update({ raw: { ...raw, Chip: chip, Status: status } }).eq("codigo", Number(data.codigo));
      await supabaseAdmin.from("gsystem_vinculos_historico").insert({ ...log, sucesso: true });
      return { ok: true };
    } catch (err: any) {
      const msg = String(err?.message ?? err).slice(0, 500);
      await supabaseAdmin.from("gsystem_vinculos_historico").insert({ ...log, sucesso: false, erro: msg });
      throw new Error(msg);
    }
  }


/**
 * Depois da sincronização: reenvia ao GSystem os vínculos de chip feitos no Gestão que o GSystem não guardou
 * (vinculosParaReplicar). Uma tentativa automática por vínculo, registrada como "replicar_chip" no histórico.
 */
export async function replicarVinculosChipPendentes(limiteMs = 60_000) {
  const inicio = Date.now();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const { vinculosParaReplicar } = await import("@/lib/gsystem-chips");
  const desde = new Date(Date.now() - 45 * 86_400_000).toISOString();
  const { data: hist } = await db.from("gsystem_vinculos_historico")
    .select("operacao, equipamento_codigo, chip, sucesso, created_at, user_id")
    .in("operacao", ["vincular_chip", "trocar_chip", "desvincular_chip", "replicar_chip"]).gte("created_at", desde).limit(5000);
  const codigos = [...new Set(((hist ?? []) as any[]).map((h) => Number(h.equipamento_codigo)).filter((n) => Number.isFinite(n)))];
  if (!codigos.length) return { tentados: 0, ok: 0, falhas: [] as string[] };
  const { data: eqs } = await db.from("gsystem_equipamentos").select("codigo, raw").in("codigo", codigos);
  const espelho = new Map<string, { chip: string | null }>(((eqs ?? []) as any[]).map((e) => [String(e.codigo), { chip: e.raw?.Chip ?? null }]));
  const iccids = [...new Set(((hist ?? []) as any[]).map((h) => String(h.chip ?? "").replace(/\D/g, "")).filter((x) => x.length >= 15))];
  const { data: cs } = iccids.length ? await db.from("estoque_chips").select("iccid, gsystem_status, gsystem_codigo").in("iccid", iccids) : { data: [] };
  const chips = new Map<string, { gsystem_status: string | null; gsystem_codigo: number | null }>(((cs ?? []) as any[]).map((c) => [c.iccid, { gsystem_status: c.gsystem_status, gsystem_codigo: c.gsystem_codigo }]));
  const lista = vinculosParaReplicar(hist ?? [], espelho, chips);
  let ok = 0;
  const falhas: string[] = [];
  for (const v of lista) {
    if (Date.now() - inicio > limiteMs) break;
    try {
      await vincularChipCore(supabaseAdmin as any, v.user_id ?? "00000000-0000-0000-0000-000000000000", { codigo: v.codigo, chip: v.iccid }, { replicacao: true });
      ok++;
    } catch (e: any) { falhas.push(`${v.codigo}: ${String(e?.message ?? e).slice(0, 200)}`); }
  }
  return { tentados: lista.length, ok, falhas };
}
