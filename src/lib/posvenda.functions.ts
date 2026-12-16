import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Atualiza a carteira do Pós-venda a partir do GSystem e das faturas. Quem tem a aba Pós-venda. */
export const atualizarCarteira = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    const { data, error } = await supabase.rpc("crm_tab_allowed", { _tab: "posvenda" });
    if (error || data !== true) throw new Error("Você não tem acesso ao Pós-venda.");
    const { atualizarCarteiraPosVenda } = await import("@/lib/posvenda-carteira.server");
    return atualizarCarteiraPosVenda();
  });

/** Recalcula o placar de risco de cancelamento (e abre planos de retenção). Quem tem a aba Pós-venda. */
export const recalcularRisco = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    const { data, error } = await supabase.rpc("crm_tab_allowed", { _tab: "posvenda" });
    if (error || data !== true) throw new Error("Você não tem acesso ao Pós-venda.");
    const { atualizarRiscoCancelamento } = await import("@/lib/risco-margem.server");
    return atualizarRiscoCancelamento();
  });

const novaOportunidadeInput = z.object({
  carteira_id: z.string().uuid(),
  titulo: z.string().max(200).default(""),
  /** Mensalidade de cada item (R$/mês). */
  valor_mensal: z.number().min(0).nullable().optional(),
  /** Ativação de cada item (R$, uma vez). */
  ativacao: z.number().min(0).nullable().optional(),
  quantidade: z.number().int().min(1).max(100000).default(1),
  observacao: z.string().max(4000).default(""),
});

/**
 * Cria no funil de Oportunidades uma oportunidade (Upsell) já ligada ao cliente da carteira.
 * Quem tem a aba Pós-venda (não precisa da aba Oportunidades); a oportunidade fica com o usuário
 * como responsável, então ele a vê no funil pelas regras de acesso da própria crm_opportunities.
 */
export const criarOportunidadePosVenda = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(novaOportunidadeInput.parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: ok, error: errAcesso } = await supabase.rpc("crm_tab_allowed", { _tab: "posvenda" });
    if (errAcesso || ok !== true) throw new Error("Você não tem acesso ao Pós-venda.");
    const { itensOfertaPosVenda, mascaraDocumento, soDigitos, tituloOportunidadePosVenda } = await import("@/lib/crm-oportunidade-posvenda");

    const { data: cli, error: errCli } = await supabase
      .from("crm_posvenda_carteira").select("id, nome, documento").eq("id", data.carteira_id).maybeSingle();
    if (errCli) throw new Error(errCli.message);
    if (!cli) throw new Error("Cliente não encontrado na carteira.");

    const { data: etapa } = await supabase
      .from("crm_pipeline_stages").select("id, default_probability")
      .eq("is_active", true).eq("is_won", false).eq("is_lost", false)
      .order("position").limit(1).maybeSingle();

    // Empresa do cadastro com o mesmo documento (só para mostrar o vínculo no funil; sem ela segue pelo nome).
    let companyId: string | null = null;
    const doc = soDigitos(cli.documento);
    if (doc) {
      const { data: emps } = await supabase
        .from("companies").select("id").or(`cnpj.eq.${doc},cnpj.eq.${mascaraDocumento(doc)}`).limit(1);
      companyId = emps?.[0]?.id ?? null;
    }

    // A oferta entra como item do contrato da oportunidade (quantidade, ativação e mensal por item), igual ao funil.
    const titulo = tituloOportunidadePosVenda(data.titulo, cli.nome);
    const oferta = itensOfertaPosVenda({
      titulo,
      quantidade: data.quantidade,
      valorMensal: data.valor_mensal ?? null,
      ativacao: data.ativacao ?? null,
    });

    const { data: row, error } = await supabase
      .from("crm_opportunities")
      .insert({
        title: titulo,
        carteira_id: cli.id,
        company_id: companyId,
        company_name: cli.nome,
        cnpj: cli.documento,
        stage_id: etapa?.id ?? null,
        probability: etapa?.default_probability ?? 0,
        expected_value: oferta.valorEsperado,
        contract_items: oferta.items,
        opportunity_type: "upsell",
        source: "posvenda",
        status: "open",
        notes: data.observacao.trim(),
        created_by: userId,
        owner_id: userId,
      })
      .select("id")
      .single();
    if (error) {
      const semMigracao = /carteira_id/.test(error.message);
      throw new Error(semMigracao ? "Falta aplicar a migração 0145 no banco." : error.message);
    }
    return { id: row!.id as string };
  });

/**
 * Colunas extras da carteira (veículos do GSystem, segmento do cadastro de empresas e último contato
 * em carteira/reuniões/oportunidades/projetos). Quem tem a aba Pós-venda; lido com service role porque
 * oportunidades e empresas têm regras de acesso próprias, e só devolve número, data e segmento por cliente.
 */
export const extrasCarteiraFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    const { data, error } = await supabase.rpc("crm_tab_allowed", { _tab: "posvenda" });
    if (error || data !== true) throw new Error("Você não tem acesso ao Pós-venda.");
    const { lerExtrasCarteira } = await import("@/lib/posvenda-carteira-extras.server");
    return lerExtrasCarteira();
  });

/**
 * Histórico do Pós-venda: valores das oportunidades geradas para os clientes da carteira, por semana.
 * Quem tem a aba Pós-venda. Lido com service role porque cada um só vê as próprias oportunidades no funil,
 * e o gráfico é da carteira toda; só devolve totais por semana (quantidade, mensal, ativação, ganhas).
 */
export const oportunidadesPorSemanaFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ semanas: z.number().int().min(1).max(52).default(12) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { data: ok, error: errAcesso } = await supabase.rpc("crm_tab_allowed", { _tab: "posvenda" });
    if (errAcesso || ok !== true) throw new Error("Você não tem acesso ao Pós-venda.");
    const { intervaloSemanas, seriePorSemana } = await import("@/lib/posvenda-oportunidades-semana");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { de, ate } = intervaloSemanas(data.semanas);
    // Um dia antes da segunda, para não perder o começo da semana pelo fuso; o corte certo é feito por dia em SP.
    const desde = new Date(Date.parse(`${de}T00:00:00Z`) - 86_400_000).toISOString();
    const opps: any[] = [];
    for (let i = 0; i < 100_000; i += 1000) {
      const { data: rows, error } = await (supabaseAdmin as any)
        .from("crm_opportunities")
        .select("id, created_at, expected_value, contract_items, status, is_teste")
        .not("carteira_id", "is", null)
        .gte("created_at", desde)
        .order("id")
        .range(i, i + 999);
      if (error) throw new Error(/carteira_id/.test(error.message) ? "Falta aplicar a migração 0145 no banco." : error.message);
      opps.push(...(rows || []));
      if (!rows || rows.length < 1000) break;
    }
    return { de, ate, linhas: seriePorSemana(opps, de, ate) };
  });
