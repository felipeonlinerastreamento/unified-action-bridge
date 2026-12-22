/**
 * Rotina dos chips Kore (pg_cron `chips-kore`, de hora em hora, e o botão "Sincronizar agora").
 * 1) Lê todos os SIM Cards da conta (GET /simcards/, 10 por página) e grava os campos kore_* em estoque_chips,
 *    na linha que já tem o ICCID (com ou sem o dígito verificador); chip novo entra com fornecedor Kore.
 *    Não mexe em número, status, fornecedor, operadora, plano e observação de chips que já existem.
 * 2) Manda os alertas de chip instalado sem conexão / nunca conectou / bloqueado que ainda não foram
 *    enviados (kore_alertas) como pop-up para os setores de kore_config (vazio = admin/gestor).
 * Server-only.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { koreConfigurado, listarSimsKore } from "@/lib/kore.server";
import { alertasDoChipKore, camposDoSimKore, chaveKoreNoEstoque, proximaPagina, type AlertaKore } from "@/lib/kore";

const db = supabaseAdmin as any;
const ID_STATUS = "chips_kore";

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

/** Alertas novos dos chips Kore instalados; devolve quantos foram enviados. */
export async function alertarKore(agora = new Date()): Promise<number> {
  const { data: cfg } = await db.from("kore_config").select("*").eq("id", 1).maybeSingle();
  if (!cfg?.alertas_ativos) return 0;
  const horas = Number(cfg.horas_sem_conexao) || 24;
  const chips: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await db.from("estoque_chips")
      .select("iccid, numero, status, gsystem_status, equipamento_codigo, kore_msisdn, kore_status, kore_conexao, kore_ultimo_acesso, kore_suspenso")
      .not("kore_msisdn", "is", null).order("iccid").range(de, de + 999);
    if (error) throw error;
    chips.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const candidatos: AlertaKore[] = chips.flatMap((c) => alertasDoChipKore({
    ...c, instalado: c.gsystem_status === "Com_Equipamento" || c.status === "Vinculado" || c.equipamento_codigo != null,
  }, agora, horas));
  if (!candidatos.length) return 0;
  const novos: AlertaKore[] = [];
  for (let i = 0; i < candidatos.length; i += 500) {
    const { data, error } = await db.from("kore_alertas")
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
    contar("sem_conexao") && `${contar("sem_conexao")} sem conexão há mais de ${horas} h`,
    contar("nunca_conectou") && `${contar("nunca_conectou")} que nunca conectaram`,
    contar("bloqueado") && `${contar("bloqueado")} bloqueado(s)/suspenso(s)`,
  ].filter(Boolean).join(", ");
  const lista = novos.slice(0, 10).map((a) => `• ${a.mensagem}`).join("\n");
  const resto = novos.length > 10 ? `\n… e mais ${novos.length - 10} em Estoque › Chips.` : "";
  await db.from("notifications").insert(pessoas.map((user_id) => ({
    user_id, type: "chips_kore", title: `📶 Chips Kore instalados: ${partes}`,
    message: `${lista}${resto}`, metadata: { link: "/estoque?tab=chips" },
  })));
  return novos.length;
}

export async function sincronizarChipsKore(opcoes: { tempoMs?: number } = {}) {
  if (!(await koreConfigurado())) return { ok: true, pulado: true as const, motivo: "Integração Kore não configurada." };
  const inicio = Date.now();
  const ate = inicio + (opcoes.tempoMs ?? 240_000);
  const iniciouEm = new Date(inicio).toISOString();
  await db.from("gsystem_sync_status").upsert({ id: ID_STATUS, last_started_at: iniciouEm, updated_at: iniciouEm });
  try {
    const sims: any[] = [];
    let total: number | null = null;
    let incompleto = false;
    for (let pagina: number | null = 1, voltas = 0; pagina && voltas < 2000; voltas++) {
      if (Date.now() > ate) { incompleto = true; break; }
      const r = await listarSimsKore(pagina);
      total ??= r.meta?.total_registros ?? null;
      sims.push(...r.sims);
      pagina = r.sims.length ? proximaPagina(r.meta) : null;
    }
    const existentes = await iccidsDoEstoque();
    const agora = new Date().toISOString();
    const atualizar: any[] = [];
    const criar: any[] = [];
    const vistos = new Set<string>();
    for (const s of sims) {
      const campos = camposDoSimKore(s);
      if (!campos) continue;
      const chave = chaveKoreNoEstoque(campos.iccid, existentes);
      if (vistos.has(chave.iccid)) continue;
      vistos.add(chave.iccid);
      const { iccid: _i, ...resto } = campos;
      const linha = { iccid: chave.iccid, ...resto, kore_synced_at: agora, updated_at: agora };
      if (chave.novo) {
        const tel = campos.kore_msisdn?.replace(/^55/, "") ?? "";
        criar.push({
          ...linha, fornecedor: "Kore", operadora: campos.kore_operadora,
          numero: tel.length >= 10 ? `(${tel.slice(0, 2)}) ${tel.slice(2, tel.length - 4)}-${tel.slice(-4)}` : campos.kore_msisdn,
          status: campos.kore_status === "bloqueado" ? "Bloqueado (Kore)" : null,
        });
      } else atualizar.push(linha);
    }
    await gravarEmLotes(atualizar);
    await gravarEmLotes(criar);
    let alertas = 0, erroAlertas: string | null = null;
    try { alertas = await alertarKore(); } catch (e: any) { erroAlertas = String(e?.message ?? e); }
    const fim = new Date().toISOString();
    const avisos = [incompleto ? "rodada parou pelo tempo antes da última página" : null, erroAlertas ? `alertas: ${erroAlertas}` : null].filter(Boolean).join(" · ");
    await db.from("gsystem_sync_status").upsert({
      id: ID_STATUS, last_finished_at: fim, last_success_at: fim, items_count: vistos.size, last_error: avisos ? avisos.slice(0, 500) : null, updated_at: fim,
    });
    return { ok: true, pulado: false as const, sims: sims.length, totalNaConta: total, atualizados: atualizar.length, novos: criar.length, alertas };
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    const fim = new Date().toISOString();
    await db.from("gsystem_sync_status").upsert({ id: ID_STATUS, last_finished_at: fim, last_error: msg.slice(0, 500), updated_at: fim });
    return { ok: false, pulado: false as const, erro: msg };
  }
}
