/**
 * Colunas extras da carteira do Pós-venda (CRM › Pós-venda › Carteira), calculadas na leitura:
 * - veiculos: equipamentos "Vinculado" no espelho do GSystem (gsystem_equipamentos) do cliente,
 *   ligados pelo nome do cliente (chaveEmpresa), pelo nome da carteira ou da empresa do cadastro;
 * - segmento: campo `companies.segmento` (Empresas › Dados) da empresa com o mesmo CNPJ/CPF,
 *   senão com o mesmo nome (só quando o nome casa com uma única empresa);
 * - último contato: o mais recente entre o contato registrado na carteira, as reuniões do cliente,
 *   as oportunidades ligadas (criação, atualização e notas) e os projetos ligados (criação,
 *   atualização e comentários).
 * Puro (sem banco) para ficar testável.
 */
import { chaveEmpresa } from "@/lib/reconnect";

export type OrigemContato = "carteira" | "reuniao" | "oportunidade" | "projeto";

export const ORIGEM_CONTATO_LABEL: Record<OrigemContato, string> = {
  carteira: "Carteira",
  reuniao: "Reunião",
  oportunidade: "Oportunidade",
  projeto: "Projeto",
};

export type ExtrasCliente = {
  veiculos: number;
  segmento: string | null;
  empresa_id: string | null;
  /** Data (aaaa-mm-dd, horário de São Paulo) do último contato. */
  ultimo_contato_em: string | null;
  ultimo_contato_origem: OrigemContato | null;
  /** Título da oportunidade/projeto que deu o último contato. */
  ultimo_contato_ref: string | null;
};

export type EntradaExtras = {
  carteira: { id: string; documento: string; nome: string; ultimo_contato_em: string | null }[];
  empresas: { id: string; name: string; cnpj: string | null; segmento: string | null }[];
  equipamentos: { cliente: string | null; status: string | null }[];
  oportunidades: { id: string; carteira_id: string | null; company_id: string | null; cnpj: string | null; company_name: string | null; title: string | null; created_at: string | null; updated_at: string | null }[];
  notasOportunidade: { opportunity_id: string; created_at: string | null }[];
  projetos: { id: string; opportunity_id: string | null; company_id: string | null; company_name: string | null; title: string | null; created_at: string | null; updated_at: string | null }[];
  comentariosProjeto: { projeto_id: string; created_at: string | null }[];
  reunioes: { carteira_id: string | null; realizada_em: string | null }[];
};

export const soDigitos = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");

/** Data aaaa-mm-dd no horário de São Paulo; texto já em data é devolvido como está. */
export function dataSP(v: string | null | undefined): string | null {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

/** Equipamento ativo em veículo: status "Vinculado" no GSystem. */
export const equipamentoEmVeiculo = (status: string | null | undefined) => String(status ?? "").toLowerCase().includes("vincul");

export function montarExtrasCarteira(e: EntradaExtras): Map<string, ExtrasCliente> {
  const out = new Map<string, ExtrasCliente>();

  // Empresa do cadastro: pelo documento; senão pelo nome, se só uma empresa tiver aquele nome.
  const empPorDoc = new Map<string, EntradaExtras["empresas"][number]>();
  const empPorNome = new Map<string, EntradaExtras["empresas"][number] | null>();
  for (const emp of e.empresas) {
    const d = soDigitos(emp.cnpj);
    if (d && !empPorDoc.has(d)) empPorDoc.set(d, emp);
    const k = chaveEmpresa(emp.name || "");
    if (k) empPorNome.set(k, empPorNome.has(k) ? null : emp);
  }

  // Cliente da carteira por documento, por nome e pela empresa ligada.
  const cliPorDoc = new Map<string, string>();
  const cliPorNome = new Map<string, string>();
  const cliPorEmpresa = new Map<string, string>();
  const chavesDoCliente = new Map<string, Set<string>>();
  for (const c of e.carteira) {
    const doc = soDigitos(c.documento);
    if (doc && !cliPorDoc.has(doc)) cliPorDoc.set(doc, c.id);
    const k = chaveEmpresa(c.nome || "");
    if (k && !cliPorNome.has(k)) cliPorNome.set(k, c.id);
    const emp = (doc && empPorDoc.get(doc)) || (k ? empPorNome.get(k) ?? null : null);
    if (emp && !cliPorEmpresa.has(emp.id)) cliPorEmpresa.set(emp.id, c.id);
    const chaves = new Set<string>();
    if (k) chaves.add(k);
    const ke = emp ? chaveEmpresa(emp.name || "") : "";
    if (ke) chaves.add(ke);
    chavesDoCliente.set(c.id, chaves);
    out.set(c.id, {
      veiculos: 0,
      segmento: emp?.segmento?.trim() || null,
      empresa_id: emp?.id ?? null,
      ultimo_contato_em: dataSP(c.ultimo_contato_em),
      ultimo_contato_origem: c.ultimo_contato_em ? "carteira" : null,
      ultimo_contato_ref: null,
    });
  }

  // Veículos: cada equipamento vinculado conta para um único cliente (o primeiro cuja chave casa).
  const cliPorChave = new Map<string, string>();
  for (const [id, chaves] of chavesDoCliente) for (const k of chaves) if (!cliPorChave.has(k)) cliPorChave.set(k, id);
  for (const eq of e.equipamentos) {
    if (!equipamentoEmVeiculo(eq.status)) continue;
    const id = cliPorChave.get(chaveEmpresa(eq.cliente || ""));
    if (id) out.get(id)!.veiculos++;
  }

  const registrar = (id: string | null | undefined, quando: string | null | undefined, origem: OrigemContato, ref: string | null) => {
    if (!id) return;
    const x = out.get(id);
    const d = dataSP(quando);
    if (!x || !d) return;
    if (!x.ultimo_contato_em || d > x.ultimo_contato_em) {
      x.ultimo_contato_em = d; x.ultimo_contato_origem = origem; x.ultimo_contato_ref = ref;
    }
  };
  const clientePorEmpresaOuNome = (companyId: string | null, cnpj: string | null, nome: string | null) =>
    (soDigitos(cnpj) && cliPorDoc.get(soDigitos(cnpj)))
    || (companyId && cliPorEmpresa.get(companyId))
    || (nome && cliPorNome.get(chaveEmpresa(nome)))
    || null;

  for (const r of e.reunioes) registrar(r.carteira_id, r.realizada_em, "reuniao", null);

  const cliDaOportunidade = new Map<string, { cli: string; titulo: string | null }>();
  for (const o of e.oportunidades) {
    const cli = (o.carteira_id && out.has(o.carteira_id) ? o.carteira_id : null) || clientePorEmpresaOuNome(o.company_id, o.cnpj, o.company_name);
    if (!cli) continue;
    cliDaOportunidade.set(o.id, { cli, titulo: o.title });
    registrar(cli, o.created_at, "oportunidade", o.title);
    registrar(cli, o.updated_at, "oportunidade", o.title);
  }
  for (const n of e.notasOportunidade) {
    const o = cliDaOportunidade.get(n.opportunity_id);
    if (o) registrar(o.cli, n.created_at, "oportunidade", o.titulo);
  }

  const cliDoProjeto = new Map<string, { cli: string; titulo: string | null }>();
  for (const p of e.projetos) {
    const cli = (p.opportunity_id && cliDaOportunidade.get(p.opportunity_id)?.cli) || clientePorEmpresaOuNome(p.company_id, null, p.company_name);
    if (!cli) continue;
    cliDoProjeto.set(p.id, { cli, titulo: p.title });
    registrar(cli, p.created_at, "projeto", p.title);
    registrar(cli, p.updated_at, "projeto", p.title);
  }
  for (const c of e.comentariosProjeto) {
    const p = cliDoProjeto.get(c.projeto_id);
    if (p) registrar(p.cli, c.created_at, "projeto", p.titulo);
  }
  return out;
}

/** Dias desde o último contato (null = nunca). */
export function diasDesde(data: string | null, hoje: string): number | null {
  if (!data) return null;
  return Math.round((Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${data}T00:00:00Z`)) / 86_400_000);
}

/** Sugestões de segmento para o cadastro de empresas (o campo aceita qualquer texto). */
export const SEGMENTOS_SUGERIDOS = [
  "Agronegócio", "Construção civil", "Distribuição", "Indústria", "Locadora de veículos", "Logística",
  "Mineração", "Órgão público", "Saneamento e energia", "Serviços", "Transporte de cargas",
  "Transporte de passageiros", "Varejo", "Outros", "A definir",
];
