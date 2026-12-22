// Chips 1NCE: funções do servidor para as telas (Configurações › Integrações, Estoque › Chips e o menu
// Ações da Central). Diagnóstico e reset: quem tem o menu Estoque ou Central. Ativar, desativar e recarga:
// só admin/gestor, com motivo, sempre registrados em nce_acoes. Credenciais: só admin.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ACOES_NCE, FORMAS_PAGAMENTO, iccidParaApi, resumoUso, validarAcao, variantesIccid, type AcaoNce } from "@/lib/nce";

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

/** Diagnóstico/reset: mesmo acesso das telas onde o chip aparece (Estoque ou Central). */
async function assertChips(supabase: any) {
  const [e, c] = await Promise.all([
    supabase.rpc("menu_liberado", { _slug: "estoque" }),
    supabase.rpc("menu_liberado", { _slug: "central" }),
  ]);
  if (e.data !== true && c.data !== true) throw new Error("Sem acesso aos chips (menus Estoque ou Central).");
}

/** Status da integração para Configurações › Integrações. */
export const integracao1nce = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertGestor(supabase, userId);
    const { config1nce, listarSims1nce } = await import("@/lib/nce.server");
    const cfg = await config1nce();
    const db = await adminDb();
    const [{ data: sync }, { data: alertas }, { count: chips }] = await Promise.all([
      db.from("gsystem_sync_status").select("last_success_at, last_finished_at, last_error, items_count").eq("id", "chips_1nce").maybeSingle(),
      db.from("nce_config").select("alertas_ativos, dias_validade, avisar_setores, forma_pagamento").eq("id", 1).maybeSingle(),
      db.from("estoque_chips").select("iccid", { count: "exact", head: true }).not("nce_iccid", "is", null),
    ]);
    const base = {
      configurado: !!(cfg.clientId && cfg.clientSecret), origem: cfg.origem,
      clientIdFinal: cfg.clientId ? cfg.clientId.slice(-4) : null,
      sync: sync ?? null, config: alertas ?? null, chipsNoEstoque: chips ?? 0,
    };
    if (!base.configurado) return { ...base, totalNaConta: null, erro: null };
    try {
      const r = await listarSims1nce(1, 1);
      return { ...base, totalNaConta: r.total, erro: null };
    } catch (e: any) {
      return { ...base, totalNaConta: null, erro: String(e?.message ?? e) };
    }
  });

/** Salva o Client ID / Client Secret do usuário de API da 1NCE (só admin). Vazio apaga. */
export const salvarCredenciais1nce = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ clientId: z.string().trim().max(300), clientSecret: z.string().trim().max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId)).admin) throw new Error("Só administradores podem alterar as credenciais da 1NCE.");
    const db = await adminDb();
    const apagar = !data.clientId && !data.clientSecret;
    if (!apagar && (!data.clientId || !data.clientSecret)) throw new Error("Informe o usuário e a senha da API da 1NCE.");
    for (const [chave, valor] of [["NCE_CLIENT_ID", data.clientId], ["NCE_CLIENT_SECRET", data.clientSecret]] as const) {
      const { error } = apagar
        ? await db.from("integracoes_segredos").delete().eq("chave", chave)
        : await db.from("integracoes_segredos").upsert({ chave, valor, updated_by: userId, updated_at: new Date().toISOString() });
      if (error) throw new Error(`Não foi possível salvar (${error.message}).`);
    }
    const { limparCache1nce, testarCredenciais1nce } = await import("@/lib/nce.server");
    limparCache1nce();
    if (apagar) return { ok: true, erro: null };
    try { await testarCredenciais1nce(); return { ok: true, erro: null }; }
    catch (e: any) { return { ok: false, erro: String(e?.message ?? e) }; }
  });

/** Alertas e forma de pagamento das recargas (admin/gestor). */
export const salvarConfig1nce = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    alertas_ativos: z.boolean(),
    dias_validade: z.number().int().min(1).max(365),
    avisar_setores: z.array(z.string().uuid()).max(50),
    forma_pagamento: z.enum(FORMAS_PAGAMENTO),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertGestor(supabase, userId);
    const db = await adminDb();
    const { error } = await db.from("nce_config").upsert({ id: 1, ...data, updated_by: userId, updated_at: new Date().toISOString() });
    if (error) throw new Error(`Não foi possível salvar (${error.message}). Confira se a migração 0162 foi aplicada.`);
    return { ok: true };
  });

/** Sincroniza agora (rodada curta; a rotina de hora em hora continua de onde parar). */
export const sincronizar1nceAgora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertGestor(supabase, userId);
    const { sincronizarChips1nce } = await import("@/lib/nce-sync.server");
    return sincronizarChips1nce({ tempoMs: 45_000, cotasPorRodada: 300 });
  });

/** Acha o ICCID do chip pela placa: espelho de equipamentos do Estoque, depois o veículo no GSystem. */
async function iccidDaPlaca(supabase: any, placa: string): Promise<{ iccid: string; equipamento: string | null } | null> {
  const { variantesBuscaPlaca } = await import("@/lib/chamados-placa");
  const { iccidDe } = await import("@/lib/chip-fornecedor");
  const alvos = variantesBuscaPlaca(placa);
  if (!alvos.length) return null;
  const doEspelho = async (filtro: (q: any) => any) => {
    const { data } = await filtro(supabase.from("gsystem_equipamentos").select("equipamento, serie, raw")).limit(5);
    const comChip = (data || []).find((r: any) => iccidDe(r.raw?.Chip));
    return comChip ? { iccid: iccidDe(comChip.raw.Chip), equipamento: String(comChip.equipamento ?? comChip.serie ?? "") || null } : null;
  };
  const achado = await doEspelho((q) => q.in("raw->>Placa", alvos));
  if (achado) return achado;
  try {
    const { findVeiculoByPlaca, equipId } = await import("@/lib/estoque-vinculos.server");
    const v = await findVeiculoByPlaca(placa, { completarPelaLista: true });
    const id = v?.Equipamento ? equipId(v.Equipamento) : "";
    if (!id) return null;
    const limpo = id.replace(/[^0-9A-Za-z-]/g, "");
    return await doEspelho((q) => q.or([`equipamento.eq.${limpo}`, `serie.eq.${limpo}`].join(",")));
  } catch { return null; }
}

/** Diagnóstico de um chip: cadastro, conexão, franquias, uso de 30 dias e últimos eventos da 1NCE. */
export const diagnosticoChip1nce = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ iccid: z.string().max(40).optional(), placa: z.string().max(12).optional() })
    .refine((x) => !!(x.iccid?.trim() || x.placa?.trim()), "Informe o ICCID ou a placa.").parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertChips(supabase);
    let iccid = (data.iccid ?? "").replace(/\D/g, "");
    let equipamento: string | null = null;
    if (!iccid && data.placa) {
      const r = await iccidDaPlaca(supabase, data.placa);
      if (!r) throw new Error(`Não achei chip para a placa ${data.placa.toUpperCase()} (sem equipamento com chip no GSystem).`);
      iccid = r.iccid; equipamento = r.equipamento;
    }
    if (iccid.length < 15) throw new Error("ICCID inválido.");
    const api = iccidParaApi(iccid);
    const n = await import("@/lib/nce.server");
    if (!(await n.nceConfigurado())) throw new Error("Integração 1NCE não configurada (Configurações › Integrações).");
    const hoje = new Date();
    const dia = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const [sim, conexao, cotaDados, cotaSms, uso, eventos] = await Promise.allSettled([
      n.sim1nce(api), n.conexao1nce(api), n.cotaDados1nce(api), n.cotaSms1nce(api),
      n.uso1nce(api, dia(new Date(hoje.getTime() - 29 * 86_400_000)), dia(hoje)), n.eventos1nce(api, 15),
    ]);
    if (sim.status === "rejected") {
      const st = (sim.reason as any)?.status;
      if (st === 404 || st === 403) return { iccid, encontrado: false as const, equipamento, motivo: "Este chip não é da conta 1NCE da empresa (ou não existe lá)." };
      throw sim.reason;
    }
    const valor = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
    const erro = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? String((r.reason as any)?.message ?? r.reason) : null);
    // Guarda no Estoque o que acabou de ler (cadastro e franquia).
    try {
      const { camposDoSim, camposDaCota } = await import("@/lib/nce");
      const campos = camposDoSim(sim.value);
      const db = await adminDb();
      const { data: linhas } = await db.from("estoque_chips").select("iccid").in("iccid", variantesIccid(iccid)).limit(1);
      if (campos && linhas?.[0]) {
        const agora = new Date().toISOString();
        await db.from("estoque_chips").update({
          ...campos, ...(cotaDados.status === "fulfilled" ? { ...camposDaCota(cotaDados.value), nce_cota_em: agora } : {}), nce_synced_at: agora,
        }).eq("iccid", linhas[0].iccid);
      }
    } catch { /* o diagnóstico vale mesmo sem gravar */ }
    const { data: historico } = await supabase.from("nce_acoes").select("acao, motivo, ok, detalhe, user_id, created_at")
      .in("iccid", variantesIccid(iccid)).order("created_at", { ascending: false }).limit(10);
    const p = await papel(supabase, userId);
    const usoV: any = valor(uso);
    return {
      iccid, encontrado: true as const, equipamento,
      sim: sim.value, conexao: valor(conexao), erroConexao: erro(conexao),
      cotaDados: valor(cotaDados), cotaSms: valor(cotaSms),
      uso: resumoUso(usoV?.stats ?? (Array.isArray(usoV) ? usoV : [])), erroUso: erro(uso),
      eventos: ((valor(eventos) as any[]) || []).slice(0, 15).map((e: any) => ({
        quando: e.timestamp ?? null, tipo: e.event_type?.description ?? null, descricao: e.description ?? null,
        gravidade: e.event_severity?.description ?? null, alerta: !!e.alert,
      })),
      historico: historico || [],
      pode: { reset: true, gerir: p.gestor },
    };
  });

/** Ação na 1NCE (reset, ativar, desativar, recarga), sempre registrada em nce_acoes. */
export const acaoChip1nce = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    iccid: z.string().min(15).max(40),
    acao: z.enum(["reset", "ativar", "desativar", "recarga"]),
    motivo: z.string().max(500).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertChips(supabase);
    const acao = data.acao as AcaoNce;
    if (ACOES_NCE[acao].soGestor) await assertGestor(supabase, userId);
    const problema = validarAcao(acao, data.motivo);
    if (problema) throw new Error(problema);
    const iccid = iccidParaApi(data.iccid);
    const n = await import("@/lib/nce.server");
    const db = await adminDb();
    let detalhe = "";
    try {
      if (acao === "reset") { await n.resetar1nce(iccid); detalhe = "Reset pedido; a 1NCE faz em alguns minutos."; }
      else if (acao === "ativar" || acao === "desativar") {
        await n.alterarStatus1nce(iccid, acao === "ativar" ? "Enabled" : "Disabled");
        detalhe = acao === "ativar" ? "Chip ativado." : "Chip desativado.";
        const { data: linhas } = await db.from("estoque_chips").select("iccid").in("iccid", variantesIccid(iccid)).limit(1);
        if (linhas?.[0]) await db.from("estoque_chips").update({ nce_status: acao === "ativar" ? "Enabled" : "Disabled", updated_at: new Date().toISOString() }).eq("iccid", linhas[0].iccid);
      } else {
        const { data: cfg } = await db.from("nce_config").select("forma_pagamento").eq("id", 1).maybeSingle();
        const forma = cfg?.forma_pagamento ?? "monthlyinvoice";
        const r = await n.recarga1nce(iccid, forma);
        const pedido = r.cabecalhos.get("location")?.split("/").pop();
        detalhe = `Recarga pedida${pedido ? ` (pedido ${pedido})` : ""}, pagamento: ${forma}.`;
      }
      await db.from("nce_acoes").insert({ iccid, acao, motivo: data.motivo?.trim() || null, ok: true, detalhe, user_id: userId });
      return { ok: true, detalhe };
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      if (!/^Modo teste/.test(msg)) await db.from("nce_acoes").insert({ iccid, acao, motivo: data.motivo?.trim() || null, ok: false, detalhe: msg.slice(0, 500), user_id: userId });
      throw new Error(msg);
    }
  });
