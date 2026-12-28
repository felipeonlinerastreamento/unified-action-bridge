/**
 * Relatórios › Uso do Online 360 (só quem tem acesso ao Financeiro).
 * relatorioUsoRoboFn traz os totais que o Online 360 registra (função SQL online360_uso, só service_role) e as
 * regras do pacote; a conta é feita na tela por montarUso (uso-robo.ts), para simular sem gravar.
 * As outras duas gravam as regras e o ajuste de um cliente. Nada daqui cobra nem escreve no GSystem.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertFinance } from "@/lib/finance.functions";
import { mesDe, ultimosMeses, type PrecoModelo } from "@/lib/custos-sistema";
import { erroFaixas, type AjusteCliente, type ConfigUso, type UsoIaCliente, type UsoMensal } from "@/lib/uso-robo";

const MESES = 12;

export type RelatorioUsoRobo = {
  /** false = o Online 360 ainda não publicou o registro de uso. */
  disponivel: boolean;
  meses: string[];
  mesAtual: string;
  mensal: UsoMensal[];
  ia: UsoIaCliente[];
  config: ConfigUso;
  ajustes: Record<string, AjusteCliente>;
  precos: { cotacao: number; modelos: Record<string, Partial<PrecoModelo>>; transcricaoUsdHora: number | null };
};

const n = (v: unknown) => Number(v ?? 0) || 0;
const nOuNull = (v: unknown) => (v == null ? null : Number(v));

export const relatorioUsoRoboFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RelatorioUsoRobo> => {
    const { supabase } = context as any;
    await assertFinance(supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { configCustos } = await import("@/lib/custos-ia.server");

    const agora = new Date();
    const meses = ultimosMeses(MESES, agora);
    const [usoRes, cfgRes, ajustesRes, custos] = await Promise.all([
      (supabaseAdmin as any).rpc("online360_uso", { p_desde: `${meses[0]}-01` }),
      supabase.from("uso_robo_config").select("*").eq("id", 1).maybeSingle(),
      supabase.from("uso_robo_clientes").select("cliente_id, placas, teto_excedente"),
      configCustos(),
    ]);
    for (const r of [usoRes, cfgRes, ajustesRes]) if (r.error) throw new Error(r.error.message);

    const mensal: UsoMensal[] = (usoRes.data?.mensal ?? []).map((l: any) => ({
      mes: String(l.mes), cliente_id: l.cliente_id ?? null, cliente: l.cliente ?? null, ativo: l.ativo ?? null, placas: nOuNull(l.placas),
      conversas: n(l.conversas), conversas_sem_resposta: n(l.conversas_sem_resposta), checklists: l.checklists ?? {},
      mensagens_servico: n(l.mensagens_servico), mensagens_modelo: n(l.mensagens_modelo),
      mensagens_informadas: n(l.mensagens_informadas), mensagens_cobraveis: n(l.mensagens_cobraveis),
      primeiro_dia: l.primeiro_dia ?? null, atualizado_em: l.atualizado_em ?? null,
    }));
    const ia: UsoIaCliente[] = (usoRes.data?.ia ?? []).map((l: any) => ({
      mes: String(l.mes), cliente_id: l.cliente_id ?? null, recurso: String(l.recurso ?? ""), modelo: String(l.modelo ?? ""), longo: l.longo === true,
      chamadas: n(l.chamadas), entrada: n(l.entrada), saida: n(l.saida), cache_leitura: n(l.cache_leitura), cache_gravacao: n(l.cache_gravacao),
      audio_segundos: n(l.audio_segundos), medido_desde: l.medido_desde ?? null,
    }));
    const c = cfgRes.data ?? {};
    const ajustes: Record<string, AjusteCliente> = {};
    for (const a of ajustesRes.data ?? []) ajustes[a.cliente_id] = { placas: nOuNull(a.placas), tetoExcedente: nOuNull(a.teto_excedente) };

    return {
      disponivel: usoRes.data?.disponivel === true,
      meses, mesAtual: mesDe(agora), mensal, ia, ajustes,
      config: {
        precoPlaca: nOuNull(c.preco_placa), usosPlaca: nOuNull(c.usos_placa), faixas: Array.isArray(c.faixas) ? c.faixas : [], inicioMes: c.inicio_mes ?? null,
        itensChecklistCurto: Number(c.itens_checklist_curto ?? 15), usosChecklistLongo: Number(c.usos_checklist_longo ?? 4),
        precoMensagem: Number(c.preco_mensagem ?? 0.035), mensagensGratis: Number(c.mensagens_gratis ?? 1000),
      },
      precos: { cotacao: custos.cotacao, modelos: custos.precos, transcricaoUsdHora: custos.transcricaoUsdHora },
    };
  });

export const salvarConfigUsoRoboFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      precoPlaca: z.number().min(0).max(100_000).nullable(),
      usosPlaca: z.number().min(0).max(100_000).nullable(),
      faixas: z.array(z.object({ ate: z.number().int().positive().nullable(), preco: z.number().min(0).max(100_000) })).max(10),
      inicioMes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable(),
      itensChecklistCurto: z.number().int().min(1).max(500),
      usosChecklistLongo: z.number().int().min(1).max(100),
      precoMensagem: z.number().min(0).max(1000),
      mensagensGratis: z.number().int().min(0).max(10_000_000),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const erro = erroFaixas(data.faixas);
    if (erro) throw new Error(erro);
    const { error } = await supabase.from("uso_robo_config").update({
      preco_placa: data.precoPlaca, usos_placa: data.usosPlaca, faixas: data.faixas, inicio_mes: data.inicioMes,
      itens_checklist_curto: data.itensChecklistCurto, usos_checklist_longo: data.usosChecklistLongo,
      preco_mensagem: data.precoMensagem, mensagens_gratis: data.mensagensGratis,
      updated_by: userId ?? null, updated_at: new Date().toISOString(),
    }).eq("id", 1);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const salvarAjusteUsoRoboFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      clienteId: z.string().uuid(),
      placas: z.number().int().min(0).max(1_000_000).nullable(),
      tetoExcedente: z.number().min(0).max(10_000_000).nullable(),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const { error } = await supabase.from("uso_robo_clientes").upsert({
      cliente_id: data.clienteId, placas: data.placas, teto_excedente: data.tetoExcedente,
      updated_by: userId ?? null, updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
