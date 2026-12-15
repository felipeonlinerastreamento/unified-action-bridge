/**
 * Lê (service role) o que as colunas extras da carteira do Pós-venda precisam e monta
 * veículos, segmento e último contato por cliente (regras em posvenda-carteira-extras.ts).
 * Lido na hora em que a tela abre, então acompanha o cadastro (espelho do GSystem, Empresas,
 * oportunidades e projetos) sem rotina própria. Quem chama já conferiu o acesso ao Pós-venda.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { montarExtrasCarteira, type EntradaExtras, type ExtrasCliente } from "@/lib/posvenda-carteira-extras";

const db = supabaseAdmin as any;

async function lerTudo(tabela: string, colunas: string, monta?: (q: any) => any, ordem = "id"): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < 200_000; i += 1000) {
    let q = db.from(tabela).select(colunas);
    if (monta) q = monta(q);
    const { data, error } = await q.order(ordem).range(i, i + 999);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Tabela opcional (migração pode faltar): vazia em caso de erro. */
const opcional = (p: Promise<any[]>) => p.catch(() => [] as any[]);

export async function lerExtrasCarteira(): Promise<Record<string, ExtrasCliente>> {
  const [carteira, empresas, equipamentos, oportunidades, notasOportunidade, projetos, comentariosProjeto, reunioes] = await Promise.all([
    lerTudo("crm_posvenda_carteira", "id, documento, nome, ultimo_contato_em", (q) => q.eq("ativo", true)),
    // Sem a coluna segmento (migração 0151 ainda não aplicada), segue sem ela.
    lerTudo("companies", "id, name, cnpj, segmento").catch(() => lerTudo("companies", "id, name, cnpj")),
    opcional(lerTudo("gsystem_equipamentos", "cliente:raw->>Cliente, status:raw->>Status", undefined, "codigo")),
    opcional(lerTudo("crm_opportunities", "id, carteira_id, company_id, cnpj, company_name, title, created_at, updated_at, is_teste")
      .catch(() => lerTudo("crm_opportunities", "id, company_id, cnpj, company_name, title, created_at, updated_at"))),
    opcional(lerTudo("crm_oportunidade_lembretes", "opportunity_id, created_at")),
    opcional(lerTudo("crm_projetos", "id, opportunity_id, company_id, company_name, title, created_at, updated_at")),
    opcional(lerTudo("crm_projeto_comentarios", "projeto_id, created_at")),
    opcional(lerTudo("crm_posvenda_reunioes", "carteira_id, realizada_em", (q) => q.not("carteira_id", "is", null))),
  ]);
  const entrada: EntradaExtras = {
    carteira,
    empresas: empresas.map((e: any) => ({ ...e, segmento: e.segmento ?? null })),
    equipamentos,
    oportunidades: oportunidades.filter((o: any) => o.is_teste !== true).map((o: any) => ({ ...o, carteira_id: o.carteira_id ?? null })),
    notasOportunidade,
    projetos,
    comentariosProjeto,
    reunioes,
  };
  return Object.fromEntries(montarExtrasCarteira(entrada));
}
