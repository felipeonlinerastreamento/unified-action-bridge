import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { cnpjConsultavel } from "@/lib/segmento-cnae";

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
  erro: string | null;
};

/**
 * CRM › Pós-venda › Carteira: preenche SÓ o segmento das empresas sem segmento que têm CNPJ,
 * algumas por chamada (a tela repete até acabar). Grava com o login de quem clicou, então o
 * histórico (migração 0152) registra a pessoa. `pular` = empresas já tentadas nesta rodada.
 */
export const preencherSegmentosCnpjFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ pular: z.array(z.string().uuid()).max(20_000).default([]), limite: z.number().int().min(1).max(10).default(6) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { data: ok, error: eAcesso } = await supabase.rpc("crm_tab_allowed", { _tab: "posvenda" });
    if (eAcesso || ok !== true) throw new Error("Você não tem acesso ao Pós-venda.");

    const pular = new Set(data.pular);
    const candidatas: { id: string; name: string; cnpj: string }[] = [];
    for (let i = 0; i < 50_000; i += 1000) {
      const { data: rows, error } = await supabase
        .from("companies")
        .select("id, name, cnpj, segmento")
        .not("cnpj", "is", null)
        .order("id")
        .range(i, i + 999);
      if (error) throw new Error(/segmento/.test(error.message) ? "Falta aplicar a migração 0151 no banco." : error.message);
      for (const r of rows || []) {
        if (!(r.segmento ?? "").trim() && cnpjConsultavel(r.cnpj) && !pular.has(r.id)) candidatas.push(r);
      }
      if (!rows || rows.length < 1000) break;
    }

    const { consultarSegmentoCnpj, CnpjLimiteConsultas } = await import("@/lib/segmento-cnpj.server");
    const resultados: ResultadoPreenchimento[] = [];
    let limitado = false;
    for (const emp of candidatas.slice(0, data.limite)) {
      try {
        const c = await consultarSegmentoCnpj(emp.cnpj);
        if (!c.segmento) {
          resultados.push({ id: emp.id, nome: emp.name, segmento: null, cnaeDescricao: c.cnaeDescricao, erro: "Atividade sem segmento correspondente" });
          continue;
        }
        const { data: upd, error } = await supabase.from("companies").update({ segmento: c.segmento }).eq("id", emp.id).select("id");
        if (error) throw new Error(error.message);
        if (!upd?.length) throw new Error("Sem permissão para alterar empresas (precisa ser atendente, gestor ou admin).");
        resultados.push({ id: emp.id, nome: emp.name, segmento: c.segmento, cnaeDescricao: c.cnaeDescricao, erro: null });
      } catch (e: any) {
        if (e instanceof CnpjLimiteConsultas) { limitado = true; break; }
        resultados.push({ id: emp.id, nome: emp.name, segmento: null, cnaeDescricao: null, erro: e?.message ?? String(e) });
        if (/permissão/.test(e?.message ?? "")) break;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    const tentadas = resultados.length;
    return { resultados, restantes: Math.max(0, candidatas.length - tentadas), limitado };
  });
