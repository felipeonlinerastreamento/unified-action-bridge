import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { linhasReconnect, resumoFrota, textoTeste, veredito, NOME_PLATAFORMA, resumoHistorico, type Plataforma } from "@/lib/rastreio";

const PLAT = z.enum(["systemsat", "yuv"]);

async function temPapel(supabase: any, userId: string, papel: "admin" | "gestor") {
  const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: papel });
  return data === true;
}
async function assertAdminOuGestor(supabase: any, userId: string) {
  if (!(await temPapel(supabase, userId, "admin")) && !(await temPapel(supabase, userId, "gestor"))) throw new Error("Só administradores e gestores.");
}
async function assertMenu(supabase: any, slug: string, nome: string) {
  const { data, error } = await supabase.rpc("menu_liberado", { _slug: slug });
  if (error || data !== true) throw new Error(`Você não tem acesso a ${nome}.`);
}
async function assertAtivo(supabase: any) {
  const { data, error } = await supabase.rpc("is_active_staff");
  if (error || data !== true) throw new Error("Usuário sem acesso.");
}

// ------------------------------------------------------------------ Configurações › Integrações

export const situacaoIntegracoesRastreio = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertAdminOuGestor(supabase, userId);
    const { situacaoConfig } = await import("@/lib/rastreio.server");
    return { plataformas: await situacaoConfig(), podeEditar: await temPapel(supabase, userId, "admin") };
  });

export const salvarIntegracaoRastreio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ plataforma: PLAT, campos: z.record(z.string().max(60), z.string().max(4000)) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await temPapel(supabase, userId, "admin"))) throw new Error("Só administradores alteram credenciais.");
    const { salvarConfigRastreio } = await import("@/lib/rastreio.server");
    await salvarConfigRastreio(data.plataforma, data.campos, userId);
    return { ok: true };
  });

export const testarIntegracaoRastreio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ plataforma: PLAT }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertAdminOuGestor(supabase, userId);
    const { testarPlataforma } = await import("@/lib/rastreio.server");
    try { return await testarPlataforma(data.plataforma); }
    catch (e) { return { ok: false as const, erro: e instanceof Error ? e.message : String(e) }; }
  });

// ------------------------------------------------------------------ Reconnect

/** Placas sem comunicar há 24 h ou mais, no formato padrão da importação de planilhas. */
export const buscarPlacasReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ plataforma: PLAT }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { data: ok, error } = await supabase.rpc("reconnect_allowed");
    if (error || ok !== true) throw new Error("Você não tem acesso ao Reconnect.");
    const { posicoesDaPlataforma } = await import("@/lib/rastreio.server");
    const posicoes = await posicoesDaPlataforma(data.plataforma, true);
    const r = linhasReconnect(posicoes);
    return { nome: `Conexão ${NOME_PLATAFORMA[data.plataforma]}`, ...r };
  });

// ------------------------------------------------------------------ Teste do técnico

export const consultarTesteEquipamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    consulta: z.string().trim().min(3).max(80),
    registrar: z.boolean().default(true),
    tecnico: z.string().max(160).nullish(),
    ticketId: z.string().uuid().nullish(),
    chatId: z.string().max(120).nullish(),
  }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertAtivo(supabase);
    const { acharNaPlataforma, registrarTeste } = await import("@/lib/rastreio.server");
    const r = await acharNaPlataforma(data.consulta);
    if (!r.configuradas.length) return { ok: false as const, erro: "Nenhuma plataforma de rastreamento configurada (Configurações › Integrações)." };
    if (!r.posicao && r.erros.length === r.configuradas.length) {
      return { ok: false as const, erro: r.erros.map((e) => `${NOME_PLATAFORMA[e.plataforma]}: ${e.erro}`).join(" · ") };
    }
    const agora = new Date();
    const v = veredito(r.posicao, agora);
    const texto = textoTeste(data.consulta, r.posicao, agora);
    if (data.registrar) {
      await registrarTeste({ consulta: data.consulta, posicao: r.posicao, veredito: v.veredito, minutos: v.minutos, texto, origem: "finalizacao", tecnico: data.tecnico, ticketId: data.ticketId, chatId: data.chatId, criadoPor: userId });
    }
    return {
      ok: true as const, veredito: v.veredito, minutos: v.minutos, texto, posicao: r.posicao, outras: r.outras,
      avisos: r.erros.map((e) => `${NOME_PLATAFORMA[e.plataforma]} fora do ar: ${e.erro}`),
    };
  });

// ------------------------------------------------------------------ Relatórios

export const relatorioComunicacaoFrota = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ atualizar: z.boolean().default(false) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertMenu(supabase, "relatorios", "Relatórios");
    const { todasPosicoes } = await import("@/lib/rastreio.server");
    const r = await todasPosicoes({ forcar: data.atualizar });
    const { linhas, totais } = resumoFrota(r.posicoes);
    // Lista das unidades (para filtrar e exportar), sem o registro bruto.
    const unidades = r.posicoes.filter((p) => p.ativo).map((p) => ({
      plataforma: p.plataforma, cliente: p.cliente, placa: p.placa || p.identificador, equipamento: p.equipamento,
      ultimaComunicacao: p.ultimaComunicacao, ignicao: p.ignicao, endereco: p.endereco,
    }));
    return { linhas, totais, unidades, erros: r.erros, configuradas: r.configuradas, geradoEm: new Date().toISOString() };
  });

export const historicoPosicoes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    consulta: z.string().trim().min(3).max(80),
    inicio: z.string().min(10).max(40),
    fim: z.string().min(10).max(40),
  }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertMenu(supabase, "relatorios", "Relatórios");
    const ini = Date.parse(data.inicio), fim = Date.parse(data.fim);
    if (!Number.isFinite(ini) || !Number.isFinite(fim) || fim <= ini) throw new Error("Período inválido.");
    if (fim - ini > 7 * 86_400_000) throw new Error("Escolha um período de até 7 dias.");
    const { historicoDaUnidade } = await import("@/lib/rastreio.server");
    const h = await historicoDaUnidade(data.consulta, new Date(ini).toISOString(), new Date(fim).toISOString());
    return {
      plataforma: h.plataforma as Plataforma, placa: h.posicao.placa || h.posicao.identificador, equipamento: h.posicao.equipamento, cliente: h.posicao.cliente,
      resumo: resumoHistorico(h.pontos), pontos: h.pontos.slice(0, 5000), brutos: h.brutos,
    };
  });
