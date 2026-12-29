/**
 * Auditoria de fornecedores (server-only, service role): importa a base de custos e confere a medição
 * contra os preços e o cadastro (histórico diário ou, antes dele existir, a situação de hoje).
 * As regras puras ficam em finance-auditoria.ts.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  cobrancaMensal, conclusoesDoFornecedor, conferirItens, estaAtivo, lerParametros, periodoDaCompetencia, planoTarifas, resumirConferencia,
  type Cadastro, type FornecedorBase, type ItemMedicao, type Tarifa,
} from "@/lib/finance-auditoria";

const db = supabaseAdmin as any;
const ok = <T,>(r: { data: T; error: any }): T => { if (r.error) throw new Error(r.error.message); return r.data; };
const chaveNome = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const diaAntes = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

async function lerTudo(consulta: () => any): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const data = ok<any[]>(await consulta().range(from, from + 999)) || [];
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

/** Cria ou atualiza os fornecedores pelo nome. Célula vazia não apaga o que já foi informado na tela. */
export async function importarBase(base: FornecedorBase[], valeDesde: string | null, userId: string) {
  const forn = await lerTudo(() => db.from("fin_fornecedores").select("id, nome, dia_vencimento, auditoria").order("id"));
  const r = { criados: 0, atualizados: 0, precosNovos: 0, precosAlterados: 0 };
  for (const b of base) {
    const a = forn.find((f) => chaveNome(f.nome) === chaveNome(b.nome));
    const p = lerParametros(a?.auditoria);
    const auditoria = { ...p, tipo: p.tipo ?? b.tipo, ciclo_inicio: b.ciclo_inicio ?? p.ciclo_inicio, ciclo_fim: b.ciclo_fim ?? p.ciclo_fim };
    const dia_vencimento = b.dia_vencimento ?? a?.dia_vencimento ?? null;
    let id: string = a?.id;
    if (!id) {
      id = ok<any>(await db.from("fin_fornecedores").insert({ nome: b.nome, auditoria, dia_vencimento, created_by: userId, updated_by: userId }).select("id").single()).id;
      r.criados++;
    } else if (dia_vencimento !== a.dia_vencimento || JSON.stringify(auditoria) !== JSON.stringify(p)) {
      ok(await db.from("fin_fornecedores").update({ auditoria, dia_vencimento, updated_by: userId }).eq("id", id));
      r.atualizados++;
    }
    const atuais = ok<Tarifa[]>(await db.from("fin_fornecedor_tarifas").select("*").eq("fornecedor_id", id)) || [];
    const { novas, alteradas } = planoTarifas(atuais, b.tarifas);
    if (alteradas.length && !valeDesde) throw new Error(`${b.nome}: há preço diferente do atual. Informe a partir de quando os preços novos valem.`);
    for (const x of alteradas) {
      if (x.antiga.vigencia_inicio && x.antiga.vigencia_inicio >= valeDesde!) throw new Error(`${b.nome} › ${x.nova.servico}: o preço atual já vale desde ${x.antiga.vigencia_inicio.split("-").reverse().join("/")}. Use uma data posterior ou corrija o preço na tela.`);
      ok(await db.from("fin_fornecedor_tarifas").update({ vigencia_fim: diaAntes(valeDesde!) }).eq("id", x.antiga.id));
    }
    const inserir = [...novas, ...alteradas.map((x) => x.nova)].map((t) => ({ fornecedor_id: id, servico: t.servico, valor_min: t.min, valor_max: t.max, observacao: t.observacao, vigencia_inicio: valeDesde, created_by: userId }));
    if (inserir.length) ok(await db.from("fin_fornecedor_tarifas").insert(inserir));
    r.precosNovos += novas.length;
    r.precosAlterados += alteradas.length;
  }
  return r;
}

async function cadastroDoPeriodo(tipo: "equipamento" | "chip", de: string, ate: string): Promise<{ linhas: Cadastro[]; base: "historico" | "atual" }> {
  const primeira = ok<any>(await db.from("fin_cadastro_historico").select("valido_de").eq("tipo", tipo).order("valido_de").limit(1).maybeSingle())?.valido_de as string | undefined;
  if (!primeira) throw new Error("O histórico do cadastro ainda está vazio. Tente de novo amanhã ou avise o suporte.");
  const historico = primeira <= de;
  const linhas = await lerTudo(() => {
    const q = db.from("fin_cadastro_historico").select("chave, identificadores, alvo, status, cliente, modelo").eq("tipo", tipo).order("id");
    return historico ? q.lte("valido_de", ate).or(`valido_ate.is.null,valido_ate.gte.${de}`) : q.is("valido_ate", null);
  });
  return { linhas, base: historico ? "historico" : "atual" };
}

export async function conferirMedicao(p: { fornecedorId: string; mes: string; itens: ItemMedicao[]; valorNota: number | null; arquivo: string | null; substituir: boolean }, userId: string) {
  const f = ok<any>(await db.from("fin_fornecedores").select("id, nome, auditoria").eq("id", p.fornecedorId).maybeSingle());
  if (!f) throw new Error("Fornecedor não encontrado.");
  const competencia = `${p.mes}-01`;
  const anterior = ok<any>(await db.from("fin_fornecedor_medicoes").select("*").eq("fornecedor_id", f.id).eq("competencia", competencia).maybeSingle());
  if (anterior && !p.substituir) return { jaExiste: true as const };
  const parametros = lerParametros(f.auditoria);
  const periodo = periodoDaCompetencia(p.mes, parametros.ciclo_inicio, parametros.ciclo_fim);
  const [cad, tarifas] = await Promise.all([
    cadastroDoPeriodo(parametros.tipo === "chip" ? "chip" : "equipamento", periodo.de, periodo.ate),
    lerTudo(() => db.from("fin_fornecedor_tarifas").select("*").eq("fornecedor_id", f.id).order("id")),
  ]);
  const itens = conferirItens({ itens: p.itens, cadastro: cad.linhas, parametros, tarifas, periodo });
  const resumo = { ...resumirConferencia(itens, p.valorNota), periodo_presumido: periodo.presumido };

  // A anterior só sai do ar; se a gravação da nova falhar, ela é regravada com os itens.
  const itensAnteriores = anterior ? await lerTudo(() => db.from("fin_fornecedor_medicao_itens").select("*").eq("medicao_id", anterior.id).order("id")) : [];
  if (anterior) ok(await db.from("fin_fornecedor_medicoes").delete().eq("id", anterior.id));
  const med = ok<any>(await db.from("fin_fornecedor_medicoes").insert({
    fornecedor_id: f.id, competencia, periodo_inicio: periodo.de, periodo_fim: periodo.ate, valor_nota: p.valorNota, valor_itens: resumo.valor_itens,
    arquivo_nome: p.arquivo, base_cadastro: cad.base, resumo, created_by: userId,
  }).select("id").single());
  try {
    for (let i = 0; i < itens.length; i += 500) {
      ok(await db.from("fin_fornecedor_medicao_itens").insert(itens.slice(i, i + 500).map((x) => ({
        medicao_id: med.id, identificador: x.identificador, servico: x.servico, valor: x.valor, dias: x.dias, resultado: x.resultado, motivo: x.motivo,
        cadastro: x.cadastro ? { cliente: x.cadastro.cliente, modelo: x.cadastro.modelo, status: x.cadastro.status, alvo: x.cadastro.alvo } : null,
      }))));
    }
  } catch (e) {
    await db.from("fin_fornecedor_medicoes").delete().eq("id", med.id);
    if (anterior) {
      await db.from("fin_fornecedor_medicoes").insert(anterior);
      for (let i = 0; i < itensAnteriores.length; i += 500) await db.from("fin_fornecedor_medicao_itens").insert(itensAnteriores.slice(i, i + 500));
    }
    throw e;
  }
  ok(await db.from("fin_evidencias").insert({
    fornecedor_id: f.id, tipo: "medicao_conferida", user_id: userId, titulo: `Medição de ${p.mes.split("-").reverse().join("/")} ${anterior ? "conferida de novo" : "conferida"}`,
    descricao: `${f.nome}: ${resumo.cobrados} item(ns) cobrado(s), ${resumo.a_conferir} a conferir e ${resumo.nao_cobrados} ativo(s) não cobrado(s).`,
    dados: { resumo, periodo, base_cadastro: cad.base, parametros, arquivo: p.arquivo, anterior: anterior ? { resumo: anterior.resumo, valor_nota: anterior.valor_nota, arquivo: anterior.arquivo_nome, tratativas: itensAnteriores.filter((x) => x.tratativa !== "pendente").map((x) => ({ identificador: x.identificador, tratativa: x.tratativa, obs: x.tratativa_obs })) } : null },
  }));
  return { jaExiste: false as const, id: med.id as string, resumo };
}

/** Conclusões por fornecedor, calculadas na hora (cobranças dos últimos 3 meses e cadastro atual). */
export async function conclusoesAuditoria() {
  const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  const de = new Date(Date.parse(`${hoje}T12:00:00Z`) - 95 * 86_400_000).toISOString().slice(0, 10);
  const ate = new Date(Date.parse(`${hoje}T12:00:00Z`) + 45 * 86_400_000).toISOString().slice(0, 10);
  const [forn, tarifas, medicoes, lancs, cad] = await Promise.all([
    lerTudo(() => db.from("fin_fornecedores").select("id, nome, documento, dia_vencimento, ativo, auditoria").eq("ativo", true).order("id")),
    lerTudo(() => db.from("fin_fornecedor_tarifas").select("*").order("id")),
    lerTudo(() => db.from("fin_fornecedor_medicoes").select("id, fornecedor_id, competencia, resumo, base_cadastro").order("competencia", { ascending: false }).order("id")),
    lerTudo(() => db.from("fin_lancamentos").select("id, valor, valor_bruto, vencimento, origem, descricao, documento_contraparte").eq("tipo", "pagar").neq("status", "cancelado").not("documento_contraparte", "is", null).gte("vencimento", de).lte("vencimento", ate).order("id")),
    lerTudo(() => db.from("fin_cadastro_historico").select("tipo, alvo, status").is("valido_ate", null).order("id")),
  ]);
  const ativos = new Map<string, number>();
  for (const c of cad) if (c.alvo && estaAtivo(c.status, c.tipo === "chip" ? "chip" : "plataforma")) { const k = `${c.tipo}|${chaveNome(c.alvo)}`; ativos.set(k, (ativos.get(k) ?? 0) + 1); }
  const cobrancas = lancs.map((l) => ({ ...l, valor: Number(l.valor), valor_bruto: l.valor_bruto == null ? null : Number(l.valor_bruto), documento: l.documento_contraparte }));
  return forn.map((f) => ({ ...f, auditoria: lerParametros(f.auditoria) })).filter((f) => f.auditoria.tipo !== null).flatMap((f) => {
    const a = f.auditoria;
    return conclusoesDoFornecedor({
      f, hoje, tarifas: tarifas.filter((t) => t.fornecedor_id === f.id), medicao: medicoes.find((m) => m.fornecedor_id === f.id) ?? null, cobranca: cobrancaMensal(f, cobrancas),
      ativos: a.alvo && a.tipo !== "outro" ? ativos.get(`${a.tipo === "chip" ? "chip" : "equipamento"}|${chaveNome(a.alvo)}`) ?? 0 : null,
    }).map((c) => ({ ...c, id: `${f.id}:${c.chave}`, fornecedor_id: f.id as string, fornecedor: f.nome as string }));
  });
}
