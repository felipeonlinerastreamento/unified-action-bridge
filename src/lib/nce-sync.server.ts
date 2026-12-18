/**
 * Rotina dos chips 1NCE (pg_cron `chips-1nce`, de hora em hora, e o botão "Sincronizar agora").
 * 1) Lê todos os SIMs da conta (GET /v2/sims, 100 por página) e grava os campos nce_* em estoque_chips,
 *    na linha que já tem o ICCID (com ou sem o dígito verificador); chip novo entra com fornecedor 1NCE.
 *    Não mexe em número, status, fornecedor, operadora, plano e observação de chips que já existem.
 * 2) Atualiza a franquia de dados e a validade (uma chamada por chip), os mais antigos primeiro,
 *    até acabar o tempo da rodada.
 * 3) Manda os alertas de franquia/validade que ainda não foram enviados (nce_alertas) como pop-up
 *    para os setores de nce_config (vazio = admin/gestor), num aviso só por pessoa.
 * Server-only.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { cotaDados1nce, listarSims1nce, nceConfigurado } from "@/lib/nce.server";
import { alertasDoChip, camposDaCota, camposDoSim, chaveNoEstoque, type AlertaNce, type SimNce } from "@/lib/nce";

const db = supabaseAdmin as any;
const ID_STATUS = "chips_1nce";

async function iccidsDoEstoque(): Promise<Set<string>> {
  const out = new Set<string>();
  for (let de = 0; ; de += 1000) {
    const { data, error } = await db.from("estoque_chips").select("iccid").range(de, de + 999);
    if (error) throw error;
    for (const r of data || []) out.add(r.iccid);
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function gravarEmLotes(linhas: any[]) {
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await db.from("estoque_chips").upsert(linhas.slice(i, i + 500), { onConflict: "iccid" });
    if (error) throw error;
  }
}

/** Franquia/validade dos chips com a informação mais antiga, até o prazo. */
async function atualizarCotas(ate: number, limite: number): Promise<{ lidas: number; erros: number }> {
  const { data } = await db.from("estoque_chips").select("iccid, nce_iccid")
    .not("nce_iccid", "is", null).order("nce_cota_em", { ascending: true, nullsFirst: true }).limit(limite);
  const fila: { iccid: string; nce_iccid: string }[] = data || [];
  let lidas = 0, erros = 0;
  const trabalhador = async () => {
    while (fila.length && Date.now() < ate) {
      const c = fila.shift()!;
      const agora = new Date().toISOString();
      try {
        const cota = await cotaDados1nce(c.nce_iccid);
        await db.from("estoque_chips").update({ ...camposDaCota(cota), nce_cota_em: agora }).eq("iccid", c.iccid);
        lidas++;
      } catch {
        // Marca a tentativa para não ficar preso no mesmo chip a cada rodada.
        await db.from("estoque_chips").update({ nce_cota_em: agora }).eq("iccid", c.iccid);
        erros++;
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, trabalhador));
  return { lidas, erros };
}

async function destinatarios(setores: string[]): Promise<string[]> {
  let ids: string[] = [];
  if (setores.length) {
    const { data } = await db.from("user_sector_assignments").select("user_id").in("sector_id", setores);
    ids = [...new Set<string>((data || []).map((r: any) => r.user_id as string))];
  }
  if (!ids.length) {
    const { data } = await db.from("user_roles").select("user_id").in("role", ["admin", "gestor"]);
    ids = [...new Set<string>((data || []).map((r: any) => r.user_id as string))];
  }
  if (!ids.length) return [];
  const { data: perfis } = await db.from("profiles").select("user_id, is_active").in("user_id", ids);
  return (perfis || []).filter((p: any) => p.is_active !== false).map((p: any) => p.user_id);
}

/** Alertas novos de franquia e validade; devolve quantos foram enviados. */
export async function alertar1nce(hoje = new Date()): Promise<number> {
  const { data: cfg } = await db.from("nce_config").select("*").eq("id", 1).maybeSingle();
  if (!cfg?.alertas_ativos) return 0;
  const dias = Number(cfg.dias_validade) || 30;
  const chips: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await db.from("estoque_chips")
      .select("iccid, numero, nce_label, nce_status, nce_quota_nivel, nce_dados_restante_mb, nce_dados_total_mb, nce_validade")
      .not("nce_iccid", "is", null).order("iccid").range(de, de + 999);
    if (error) throw error;
    chips.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const candidatos: AlertaNce[] = chips.flatMap((c) => alertasDoChip(c, hoje, dias));
  if (!candidatos.length) return 0;
  const novos: AlertaNce[] = [];
  for (let i = 0; i < candidatos.length; i += 500) {
    const { data, error } = await db.from("nce_alertas")
      .upsert(candidatos.slice(i, i + 500).map((a) => ({ iccid: a.iccid, tipo: a.tipo, chave: a.chave, mensagem: a.mensagem })), { onConflict: "iccid,chave", ignoreDuplicates: true })
      .select("iccid, tipo, chave, mensagem");
    if (error) throw error;
    novos.push(...(data || []));
  }
  if (!novos.length) return 0;
  const pessoas = await destinatarios(cfg.avisar_setores || []);
  if (!pessoas.length) return novos.length;
  const contar = (t: string) => novos.filter((a) => a.tipo === t).length;
  const partes = [
    contar("dados_esgotado") && `${contar("dados_esgotado")} com franquia esgotada`,
    contar("dados_baixo") && `${contar("dados_baixo")} com menos de 20% da franquia`,
    contar("validade") && `${contar("validade")} com validade perto do fim`,
  ].filter(Boolean).join(", ");
  const lista = novos.slice(0, 10).map((a) => `• ${a.mensagem}`).join("\n");
  const resto = novos.length > 10 ? `\n… e mais ${novos.length - 10} em Estoque › Chips.` : "";
  await db.from("notifications").insert(pessoas.map((user_id) => ({
    user_id, type: "chips_1nce", title: `📶 Chips 1NCE: ${partes}`,
    message: `${lista}${resto}`, metadata: { link: "/estoque?tab=chips" },
  })));
  return novos.length;
}

export async function sincronizarChips1nce(opcoes: { tempoMs?: number; cotasPorRodada?: number } = {}) {
  if (!(await nceConfigurado())) return { ok: true, pulado: true as const, motivo: "Integração 1NCE não configurada." };
  const inicio = Date.now();
  const ate = inicio + (opcoes.tempoMs ?? 240_000);
  const iniciouEm = new Date(inicio).toISOString();
  await db.from("gsystem_sync_status").upsert({ id: ID_STATUS, last_started_at: iniciouEm, updated_at: iniciouEm });
  try {
    const sims: SimNce[] = [];
    let total: number | null = null;
    for (let pagina = 1; pagina <= 1000; pagina++) {
      const r = await listarSims1nce(pagina, 100);
      total ??= r.total;
      sims.push(...r.sims);
      if (!r.sims.length || (r.totalPaginas != null ? pagina >= r.totalPaginas : r.sims.length < 100)) break;
    }
    const existentes = await iccidsDoEstoque();
    const agora = new Date().toISOString();
    const atualizar: any[] = [];
    const criar: any[] = [];
    const vistos = new Set<string>();
    for (const s of sims) {
      const campos = camposDoSim(s);
      const chave = campos && chaveNoEstoque(s, existentes);
      if (!campos || !chave || vistos.has(chave.iccid)) continue;
      vistos.add(chave.iccid);
      const linha = { iccid: chave.iccid, ...campos, nce_synced_at: agora, updated_at: agora };
      if (chave.novo) criar.push({ ...linha, numero: campos.nce_msisdn, fornecedor: "1NCE", operadora: "1NCE", status: campos.nce_status === "Disabled" ? "Desativado (1NCE)" : null });
      else atualizar.push(linha);
    }
    await gravarEmLotes(atualizar);
    await gravarEmLotes(criar);
    const cotas = await atualizarCotas(ate, opcoes.cotasPorRodada ?? 2000);
    let alertas = 0, erroAlertas: string | null = null;
    try { alertas = await alertar1nce(); } catch (e: any) { erroAlertas = String(e?.message ?? e); }
    const fim = new Date().toISOString();
    const avisos = [cotas.erros ? `${cotas.erros} franquia(s) não lidas nesta rodada` : null, erroAlertas ? `alertas: ${erroAlertas}` : null].filter(Boolean).join(" · ");
    await db.from("gsystem_sync_status").upsert({
      id: ID_STATUS, last_finished_at: fim, last_success_at: fim, items_count: vistos.size, last_error: avisos ? avisos.slice(0, 500) : null, updated_at: fim,
    });
    return { ok: true, pulado: false as const, sims: sims.length, totalNaConta: total, atualizados: atualizar.length, novos: criar.length, cotas: cotas.lidas, alertas };
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    const fim = new Date().toISOString();
    await db.from("gsystem_sync_status").upsert({ id: ID_STATUS, last_finished_at: fim, last_error: msg.slice(0, 500), updated_at: fim });
    return { ok: false, pulado: false as const, erro: msg };
  }
}
