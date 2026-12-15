import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { cnpjConsultavel, SEGMENTO_A_DEFINIR, semSegmento } from "@/lib/segmento-cnae";

/** Empresas › Dados: segmento sugerido pelo CNPJ (só consulta; quem salva é o cadastro). */
export const buscarSegmentoPorCnpjFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ cnpj: z.string().max(30) }).parse(d))
  .handler(async ({ data }) => {
    const { consultarSegmentoCnpj } = await import("@/lib/segmento-cnpj.server");
    return consultarSegmentoCnpj(data.cnpj);
  });

export type ResultadoPreenchimento = {
  id: string;
  nome: string;
  segmento: string | null;
  cnaeDescricao: string | null;
  /** Motivo do "A definir" ou erro (quando segmento = null, a empresa ficou como estava). */
  erro: string | null;
};

/**
 * CRM › Pós-venda › Carteira: preenche SÓ o segmento das empresas sem segmento, um lote por chamada
 * (a tela repete até acabar). Com CNPJ: pela atividade na Receita (6 por chamada). Sem CNPJ, CPF,
 * CNPJ não encontrado ou atividade sem correspondência: "A definir". Grava com o login de quem
 * clicou, então o histórico (migração 0152) conta a atividade para a pessoa. Falha de rede ou
 * limite da consulta não marca nada (fica para a próxima rodada). `pular` = já tentadas nesta rodada.
 */
export const preencherSegmentosCnpjFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ pular: z.array(z.string().uuid()).max(20_000).default([]), limite: z.number().int().min(1).max(10).default(6) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { data: ok, error: eAcesso } = await supabase.rpc("crm_tab_allowed", { _tab: "posvenda" });
    if (eAcesso || ok !== true) throw new Error("Você não tem acesso ao Pós-venda.");

    const pular = new Set(data.pular);
    const candidatas: { id: string; name: string; cnpj: string | null }[] = [];
    for (let i = 0; i < 50_000; i += 1000) {
      const { data: rows, error } = await supabase
        .from("companies")
        .select("id, name, cnpj, segmento")
        .order("id")
        .range(i, i + 999);
      if (error) throw new Error(/segmento/.test(error.message) ? "Falta aplicar a migração 0151 no banco." : error.message);
      for (const r of rows || []) if (semSegmento(r.segmento) && !pular.has(r.id)) candidatas.push(r);
      if (!rows || rows.length < 1000) break;
    }

    const SEM_PERMISSAO = "Sem permissão para alterar empresas (precisa ser atendente, gestor ou admin).";
    const gravar = async (ids: string[], segmento: string) => {
      const { data: upd, error } = await supabase.from("companies").update({ segmento }).in("id", ids).select("id");
      if (error) throw new Error(error.message);
      if (!upd?.length) throw new Error(SEM_PERMISSAO);
      return new Set<string>((upd as { id: string }[]).map((u) => u.id));
    };

    const resultados: ResultadoPreenchimento[] = [];
    const comCnpj = candidatas.filter((c) => cnpjConsultavel(c.cnpj));
    const semCnpj = candidatas.filter((c) => !cnpjConsultavel(c.cnpj));

    // 1) Sem CNPJ (ou CPF): "A definir" direto, em lote.
    if (semCnpj.length) {
      const lote = semCnpj.slice(0, 300);
      const gravadas = await gravar(lote.map((c) => c.id), SEGMENTO_A_DEFINIR);
      for (const c of lote) {
        resultados.push(gravadas.has(c.id)
          ? { id: c.id, nome: c.name, segmento: SEGMENTO_A_DEFINIR, cnaeDescricao: c.cnpj ? "CPF ou CNPJ incompleto" : "Sem CNPJ no cadastro", erro: null }
          : { id: c.id, nome: c.name, segmento: null, cnaeDescricao: null, erro: SEM_PERMISSAO });
      }
      return { resultados, restantes: Math.max(0, candidatas.length - lote.length), limitado: false };
    }

    // 2) Com CNPJ: consulta a Receita.
    const { consultarSegmentoCnpj, CnpjLimiteConsultas, CnpjNaoEncontrado } = await import("@/lib/segmento-cnpj.server");
    let limitado = false;
    for (const emp of comCnpj.slice(0, data.limite)) {
      let segmento: string;
      let cnaeDescricao: string | null = null;
      let motivo: string | null = null;
      try {
        const c = await consultarSegmentoCnpj(emp.cnpj!);
        cnaeDescricao = c.cnaeDescricao;
        segmento = c.segmento ?? SEGMENTO_A_DEFINIR;
        if (!c.segmento) motivo = "Atividade sem segmento correspondente";
      } catch (e: any) {
        if (e instanceof CnpjLimiteConsultas) { limitado = true; break; }
        if (!(e instanceof CnpjNaoEncontrado)) {
          // Falha de rede/serviço: não marca, tenta de novo numa próxima rodada.
          resultados.push({ id: emp.id, nome: emp.name, segmento: null, cnaeDescricao: null, erro: e?.message ?? String(e) });
          continue;
        }
        segmento = SEGMENTO_A_DEFINIR;
        motivo = "CNPJ não encontrado na Receita";
      }
      try {
        await gravar([emp.id], segmento);
        resultados.push({ id: emp.id, nome: emp.name, segmento, cnaeDescricao: motivo ?? cnaeDescricao, erro: null });
      } catch (e: any) {
        resultados.push({ id: emp.id, nome: emp.name, segmento: null, cnaeDescricao: null, erro: e?.message ?? String(e) });
        if (e?.message === SEM_PERMISSAO) break;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    return { resultados, restantes: Math.max(0, candidatas.length - resultados.length), limitado };
  });
