// Chips Kore (Saitro GSIM): funções do servidor para as telas (Configurações › Integrações e Estoque › Chips).
// Diagnóstico: quem tem o menu Estoque ou Central. Bloquear/desbloquear: só admin/gestor, com motivo, sempre
// registrado em kore_acoes. Usuário e senha da API: só admin.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { variantesIccid } from "@/lib/nce";
import { camposDoSimKore, msisdnParaApi, validarAcaoKore, type AcaoKore } from "@/lib/kore";

const adminDb = async (): Promise<any> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

async function papel(supabase: any, userId: string) {
  const [{ data: a }, { data: g }] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_role", { _user_id: userId, _role: "gestor" }),
  ]);
  return { admin: a === true, gestor: a === true || g === true };
}

async function assertGestor(supabase: any, userId: string) {
  if (!(await papel(supabase, userId)).gestor) throw new Error("Só administradores e gestores podem fazer isso.");
}

async function assertChips(supabase: any) {
  const [e, c] = await Promise.all([
    supabase.rpc("menu_liberado", { _slug: "estoque" }),
    supabase.rpc("menu_liberado", { _slug: "central" }),
  ]);
  if (e.data !== true && c.data !== true) throw new Error("Sem acesso aos chips (menus Estoque ou Central).");
}

/** Status da integração para Configurações › Integrações. */
export const integracaoKore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertGestor(supabase, userId);
    const { configKore, listarSimsKore, IP_SAIDA_GESTAO } = await import("@/lib/kore.server");
    const cfg = await configKore();
    const db = await adminDb();
    const [{ data: sync }, { data: config }, { count: chips }] = await Promise.all([
      db.from("gsystem_sync_status").select("last_success_at, last_finished_at, last_error, items_count").eq("id", "chips_kore").maybeSingle(),
      db.from("kore_config").select("alertas_ativos, horas_sem_conexao, avisar_setores").eq("id", 1).maybeSingle(),
      db.from("estoque_chips").select("iccid", { count: "exact", head: true }).not("kore_msisdn", "is", null),
    ]);
    const base = {
      configurado: !!(cfg.usuario && cfg.senha), origem: cfg.origem, usuario: cfg.usuario, ip: IP_SAIDA_GESTAO,
      sync: sync ?? null, config: config ?? null, chipsNoEstoque: chips ?? 0,
    };
    if (!base.configurado) return { ...base, totalNaConta: null, erro: null };
    try {
      const r = await listarSimsKore(1);
      return { ...base, totalNaConta: r.meta?.total_registros ?? null, erro: null };
    } catch (e: any) {
      return { ...base, totalNaConta: null, erro: String(e?.message ?? e) };
    }
  });

/** Salva usuário e senha da API da Kore (só admin). Vazio apaga. */
export const salvarCredenciaisKore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ usuario: z.string().trim().max(200), senha: z.string().max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId)).admin) throw new Error("Só administradores podem alterar o acesso da Kore.");
    const db = await adminDb();
    const apagar = !data.usuario && !data.senha;
    if (!apagar && (!data.usuario || !data.senha)) throw new Error("Informe o usuário e a senha da API.");
    for (const [chave, valor] of [["KORE_USUARIO", data.usuario], ["KORE_SENHA", data.senha]] as const) {
      const { error } = apagar
        ? await db.from("integracoes_segredos").delete().eq("chave", chave)
        : await db.from("integracoes_segredos").upsert({ chave, valor, updated_by: userId, updated_at: new Date().toISOString() });
      if (error) throw new Error(`Não foi possível salvar (${error.message}).`);
    }
    await db.from("integracoes_segredos").delete().eq("chave", "KORE_TOKEN");
    const { limparCacheKore, testarCredenciaisKore } = await import("@/lib/kore.server");
    limparCacheKore();
    if (apagar) return { ok: true, erro: null };
    try { await testarCredenciaisKore(); return { ok: true, erro: null }; }
    catch (e: any) { return { ok: false, erro: String(e?.message ?? e) }; }
  });

/** Alertas (admin/gestor). */
export const salvarConfigKore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    alertas_ativos: z.boolean(),
    horas_sem_conexao: z.number().int().min(1).max(720),
    avisar_setores: z.array(z.string().uuid()).max(50),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertGestor(supabase, userId);
    const db = await adminDb();
    const { error } = await db.from("kore_config").upsert({ id: 1, ...data, updated_by: userId, updated_at: new Date().toISOString() });
    if (error) throw new Error(`Não foi possível salvar (${error.message}). Confira se a migração 0173 foi aplicada.`);
    return { ok: true };
  });

export const sincronizarKoreAgora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertGestor(supabase, userId);
    const { sincronizarChipsKore } = await import("@/lib/kore-sync.server");
    return sincronizarChipsKore({ tempoMs: 45_000 });
  });

/** MSISDN do chip: o que a sincronização guardou; sem isso, procura na Kore pelo ICCID. */
async function msisdnDoChip(iccid: string): Promise<string | null> {
  const db = await adminDb();
  const { data } = await db.from("estoque_chips").select("kore_msisdn").in("iccid", variantesIccid(iccid)).not("kore_msisdn", "is", null).limit(1);
  if (data?.[0]?.kore_msisdn) return data[0].kore_msisdn;
  const { buscarDispositivoKore } = await import("@/lib/kore.server");
  for (const v of variantesIccid(iccid)) {
    try {
      const r: any = await buscarDispositivoKore("iccid", v);
      const achado = Array.isArray(r?.objetos) ? r.objetos[0] : Array.isArray(r) ? r[0] : r;
      const m = String(achado?.msisdn ?? "").replace(/\D/g, "");
      if (m) return m;
    } catch { /* tenta a outra forma do ICCID */ }
  }
  return null;
}

const diaSP = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

/** Diagnóstico de um chip Kore: cadastro, conexão, bloqueios e sessões de dados de hoje e ontem. */
export const diagnosticoChipKore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ iccid: z.string().max(40).optional(), placa: z.string().max(12).optional() })
    .refine((x) => !!(x.iccid?.trim() || x.placa?.trim()), "Informe o ICCID ou a placa.").parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertChips(supabase);
    let iccid = (data.iccid ?? "").replace(/\D/g, "");
    // Pela placa (menu Ações da Central): mesma busca do diagnóstico 1NCE.
    if (!iccid && data.placa) {
      const { iccidDaPlaca } = await import("@/lib/chip-da-placa.server");
      const r = await iccidDaPlaca(supabase, data.placa);
      if (!r) throw new Error(`Não achei chip para a placa ${data.placa.toUpperCase()} (sem equipamento com chip no GSystem).`);
      iccid = r.iccid;
    }
    if (iccid.length < 15) throw new Error("ICCID inválido.");
    const k = await import("@/lib/kore.server");
    if (!(await k.koreConfigurado())) throw new Error("Integração Kore não configurada (Configurações › Integrações).");
    const msisdn = await msisdnDoChip(iccid);
    if (!msisdn) return { iccid, encontrado: false as const, motivo: "Este chip não é da conta Kore da empresa (ou não existe lá)." };
    const api = msisdnParaApi(msisdn);
    const hoje = new Date();
    const [sim, sHoje, sOntem] = await Promise.allSettled([
      k.simKore(api), k.sessoesDadosKore(api, diaSP(hoje)), k.sessoesDadosKore(api, diaSP(new Date(hoje.getTime() - 86_400_000))),
    ]);
    if (sim.status === "rejected") {
      if ((sim.reason as any)?.status === 404) return { iccid, encontrado: false as const, motivo: "Este chip não é da conta Kore da empresa (ou não existe lá)." };
      throw sim.reason;
    }
    // Guarda no Estoque o que acabou de ler.
    try {
      const campos = camposDoSimKore(sim.value);
      const db = await adminDb();
      const { data: linhas } = await db.from("estoque_chips").select("iccid").in("iccid", variantesIccid(iccid)).limit(1);
      if (campos && linhas?.[0]) {
        const { iccid: _i, ...resto } = campos;
        const agora = new Date().toISOString();
        await db.from("estoque_chips").update({ ...resto, kore_synced_at: agora, updated_at: agora }).eq("iccid", linhas[0].iccid);
      }
    } catch { /* o diagnóstico vale mesmo sem gravar */ }
    const sessoes = [sHoje, sOntem].flatMap((r) => (r.status === "fulfilled" ? r.value : []))
      .map((s: any) => ({
        inicio: s.dt_inicio ?? null, fim: s.dt_fim ?? null, duracao: Number(s.duracao_segundos) || null,
        total: s.total ?? null, apn: s.apn ?? null, tecnologia: s.tecnologia ?? null, ip: s.ip ?? null,
      }))
      .sort((a, b) => String(b.inicio).localeCompare(String(a.inicio)))
      .slice(0, 30);
    const erroSessoes = [sHoje, sOntem].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    const { data: historico } = await supabase.from("kore_acoes").select("acao, motivo, ok, detalhe, solicitacao, user_id, created_at")
      .in("iccid", variantesIccid(iccid)).order("created_at", { ascending: false }).limit(10);
    const p = await papel(supabase, userId);
    return {
      iccid, encontrado: true as const, msisdn: api, sim: sim.value, sessoes,
      erroSessoes: erroSessoes ? String((erroSessoes.reason as any)?.message ?? erroSessoes.reason) : null,
      historico: historico || [], pode: { gerir: p.gestor },
    };
  });

/** Bloquear/desbloquear a linha na Kore (admin/gestor, com motivo), sempre registrado em kore_acoes. */
export const acaoChipKore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    iccid: z.string().min(15).max(40),
    acao: z.enum(["bloquear", "desbloquear"]),
    motivo: z.string().max(500),
    tipoBloqueio: z.enum(["administrativo", "financeiro"]).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertChips(supabase);
    await assertGestor(supabase, userId);
    const acao = data.acao as AcaoKore;
    const problema = validarAcaoKore(acao, data.motivo);
    if (problema) throw new Error(problema);
    const iccid = data.iccid.replace(/\D/g, "");
    const msisdn = await msisdnDoChip(iccid);
    if (!msisdn) throw new Error("Não achei a linha deste chip na Kore.");
    const api = msisdnParaApi(msisdn);
    const k = await import("@/lib/kore.server");
    const { solicitacaoDaResposta } = await import("@/lib/kore");
    const db = await adminDb();
    const motivo = data.motivo.trim();
    try {
      const r = acao === "bloquear" ? await k.bloquearKore([api], data.tipoBloqueio ?? "administrativo") : await k.desbloquearKore([api]);
      const solicitacao = solicitacaoDaResposta(r);
      const detalhe = `${acao === "bloquear" ? "Bloqueio" : "Desbloqueio"} pedido à Saitro${solicitacao ? ` (solicitação ${solicitacao})` : ""}; pode levar alguns minutos.`;
      await db.from("kore_acoes").insert({ iccid, msisdn: api, acao, motivo, ok: true, solicitacao, detalhe, user_id: userId });
      return { ok: true, detalhe };
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (!/^Modo teste/.test(msg)) await db.from("kore_acoes").insert({ iccid, msisdn: api, acao, motivo, ok: false, detalhe: msg.slice(0, 500), user_id: userId });
      throw new Error(msg);
    }
  });
