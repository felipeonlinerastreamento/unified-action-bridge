/**
 * Fornecedores do Financeiro (server-only, service role): contagens do mês (GSystem e serviços técnicos),
 * conferência das cobranças com evidências, leitura da caixa financeiro@, aprovação e importação do DDA.
 * As regras puras ficam em finance-fornecedores.ts.
 */
import { lerTributosRtc, resumoRtc, type TributosRtc } from "@/lib/finance-rtc";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  acharFornecedor, aumentoVsAnteriores, calcularEsperado, casarDda, competenciaDaCobranca, conferirCobranca, contarEquipamentos,
  contarServicos, lerXmlNota, normalizarRegras, soDigitos, type CanalServico, type ItemDda, type NotaXml, type ServicoConcluido, valorDeConferencia, valorIntegral,
} from "@/lib/finance-fornecedores";

import {
  completarPrincipal, guiaSuspeita, mesmaCobranca, parDistinto, SEPARADO_LABEL, triarDocumento, type TipoSeparado,
} from "@/lib/finance-duplicidade";

const db = supabaseAdmin as any;
const brl = (n: number | null | undefined) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function lerTudo(table: string, cols: string, filtro?: (q: any) => any): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select(cols).range(from, from + 999);
    if (filtro) q = filtro(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function evidencia(e: { fornecedor_id?: string | null; lancamento_id?: string | null; tipo: string; titulo: string; descricao?: string | null; dados?: unknown; user_id?: string | null }) {
  await db.from("fin_evidencias").insert({ ...e, dados: e.dados ?? {} });
}

// ------------------------------------------------------------------ contagens do mês
const fimDoMes = (mes: string) => { const [y, m] = mes.split("-").map(Number); return new Date(Date.UTC(y, m, 1)).toISOString(); };

export async function contagensDoMes(mes: string) {
  const [equip, tickets] = await Promise.all([
    lerTudo("gsystem_equipamentos", "raw"),
    lerTudo("service_tickets", "id, closed_at", (q) => q.eq("tech_stage", "concluido").gte("closed_at", `${mes}-01T03:00:00Z`).lt("closed_at", fimDoMes(mes).replace("T00:00:00.000Z", "T03:00:00Z"))),
  ]);
  const raws = equip.map((e) => e.raw || {});
  const servicos: ServicoConcluido[] = [];
  const ids = tickets.map((t) => t.id);
  const fechado = new Map(tickets.map((t) => [t.id, t.closed_at]));
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await db.from("technical_service_terms").select("ticket_id, service_type, schedule_kind, status, superseded_by").in("ticket_id", ids.slice(i, i + 300));
    const porTicket = new Map<string, any>();
    for (const t of data || []) if (!t.superseded_by && t.status !== "cancelado") porTicket.set(t.ticket_id, t);
    for (const [tid, t] of porTicket) servicos.push({ service_type: t.service_type, schedule_kind: t.schedule_kind, concluido_em: fechado.get(tid) ?? null });
  }
  const cache = new Map<string, number>();
  return {
    veiculos: (f?: string) => { const k = `v:${f ?? ""}`; if (!cache.has(k)) cache.set(k, contarEquipamentos(raws, "veiculo", f)); return cache.get(k)!; },
    chips: (f?: string) => { const k = `c:${f ?? ""}`; if (!cache.has(k)) cache.set(k, contarEquipamentos(raws, "chip", f)); return cache.get(k)!; },
    servicos: (canal: CanalServico) => contarServicos(servicos, mes, canal),
    resumo: { equipamentos: raws.length, servicosConcluidos: servicos.length },
  };
}

/** Simulação da cobrança de um fornecedor num mês (tela Fornecedores). */
export async function simularCobranca(fornecedorId: string, mes: string) {
  const { data: f } = await db.from("fin_fornecedores").select("*").eq("id", fornecedorId).maybeSingle();
  if (!f) throw new Error("Fornecedor não encontrado.");
  const c = await contagensDoMes(mes);
  return { mes, ...calcularEsperado(normalizarRegras(f.regras), c, mes), base: c.resumo };
}

// ------------------------------------------------------------------ conferência de uma cobrança
export async function conferirLancamento(lancId: string, userId: string | null = null) {
  const { data: l } = await db.from("fin_lancamentos").select("*").eq("id", lancId).maybeSingle();
  if (!l || !l.fornecedor_id) return null;
  const { data: f } = await db.from("fin_fornecedores").select("*").eq("id", l.fornecedor_id).maybeSingle();
  if (!f) return null;
  const regras = normalizarRegras(f.regras);
  const mes = (l.competencia ? String(l.competencia).slice(0, 7) : null) ?? competenciaDaCobranca(l.data_emissao || l.vencimento || new Date().toISOString().slice(0, 10), f.competencia_ref);
  let esperado: { total: number; itens: any[] } | null = null;
  if (regras.length && mes) esperado = calcularEsperado(regras, await contagensDoMes(mes), mes);
  const base = valorDeConferencia(l);
  const conf = conferirCobranca(base, esperado?.total ?? null, Number(f.tolerancia_pct) || 0);
  const { data: ant } = await db.from("fin_lancamentos").select("valor, valor_bruto, vencimento").eq("fornecedor_id", f.id).eq("tipo", "pagar").neq("status", "cancelado").neq("id", l.id)
    .lt("vencimento", l.vencimento || "9999-12-31").order("vencimento", { ascending: false }).limit(6);
  // Compara integral com integral; se as anteriores não têm a nota, compara o que foi pago com o que foi pago.
  const antBruto = (ant || []).filter((a: any) => a.valor_bruto != null);
  const usaBruto = l.valor_bruto != null && antBruto.length > 0;
  const atualCmp = usaBruto ? base : Number(l.valor);
  const aumento = aumentoVsAnteriores(atualCmp, (usaBruto ? antBruto.map((a: any) => Number(a.valor_bruto)) : (ant || []).map((a: any) => Number(a.valor))), Number(f.tolerancia_pct) || 0);
  const conferencia = { mes, valor_conferido: base, integral: l.valor_bruto != null, status: conf.status, diferenca: conf.diferenca, pct: conf.pct, itens: esperado?.itens ?? [], anteriores: aumento, em: new Date().toISOString() };
  await db.from("fin_lancamentos").update({ valor_esperado: esperado?.total ?? null, conferencia }).eq("id", l.id);
  const ja = new Set(((await db.from("fin_evidencias").select("tipo").eq("lancamento_id", l.id)).data || []).map((e: any) => e.tipo));
  if ((conf.status === "acima" || conf.status === "abaixo") && !ja.has("valor_divergente")) {
    await evidencia({
      fornecedor_id: f.id, lancamento_id: l.id, tipo: "valor_divergente", user_id: userId,
      titulo: `Cobrança ${conf.status === "acima" ? "acima" : "abaixo"} do esperado`,
      descricao: `${f.nome}: cobrado ${brl(base)}${l.valor_bruto != null ? " (valor integral da NF)" : ""}, esperado ${brl(esperado?.total)} (${conf.pct?.toLocaleString("pt-BR")}%, tolerância ${f.tolerancia_pct}%) — competência ${mes?.split("-").reverse().join("/")}.`,
      dados: { valor: base, valor_a_pagar: Number(l.valor), esperado: esperado?.total, itens: esperado?.itens, regras, tolerancia_pct: f.tolerancia_pct, mes },
    });
  }
  if (aumento?.aumentou && !ja.has("aumento_valor")) {
    await evidencia({
      fornecedor_id: f.id, lancamento_id: l.id, tipo: "aumento_valor", user_id: userId,
      titulo: "Valor maior que as cobranças anteriores",
      descricao: `${f.nome}: ${brl(atualCmp)} contra média de ${brl(aumento.media)} nas últimas ${(ant || []).length} cobrança(s) (+${aumento.pct.toLocaleString("pt-BR")}%).`,
      dados: { valor: atualCmp, anteriores: ant, media: aumento.media, pct: aumento.pct },
    });
  }
  return conferencia;
}

// ------------------------------------------------------------------ aprovação
export async function decidirAprovacao(id: string, decisao: "aprovado" | "reprovado", obs: string | null, userId: string) {
  const { data: l } = await db.from("fin_lancamentos").select("id, status, descricao, linha_digitavel, valor, valor_esperado, conferencia, fornecedor_id, contraparte, vencimento, aprovacao").eq("id", id).maybeSingle();
  if (!l) throw new Error("Lançamento não encontrado.");
  // Selecionada em lote e já juntada a outra aprovada há pouco.
  if (l.status === "cancelado") return { ok: true, repetidas: 0 };
  const golpe = decisao === "aprovado" ? guiaSuspeita(l) : null;
  if (golpe) throw new Error(`${l.contraparte ?? "Guia"} ${brl(l.valor)}: ${golpe}`);
  const { data: perfil } = await db.from("profiles").select("name").eq("user_id", userId).maybeSingle();
  const { error } = await db.from("fin_lancamentos").update({ aprovacao: decisao, aprovado_por: userId, aprovado_em: new Date().toISOString(), aprovacao_obs: obs, revisado: true }).eq("id", id);
  if (error) throw new Error(error.message);
  await evidencia({
    fornecedor_id: l.fornecedor_id, lancamento_id: l.id, tipo: "aprovacao", user_id: userId,
    titulo: decisao === "aprovado" ? "Aprovado para pagamento" : "Pagamento reprovado",
    descricao: `${perfil?.name ?? "Usuário"} ${decisao === "aprovado" ? "aprovou" : "reprovou"} ${l.contraparte ?? ""} ${brl(l.valor)}${l.valor_esperado != null ? ` (esperado ${brl(l.valor_esperado)})` : ""}${obs ? ` — ${obs}` : ""}.`,
    dados: { valor: l.valor, esperado: l.valor_esperado, conferencia: l.conferencia, anterior: l.aprovacao, vencimento: l.vencimento },
  });
  return { ok: true, repetidas: decisao === "aprovado" ? await juntarCertas(id, userId) : 0 };
}

// ------------------------------------------------------------------ repetidas e fora da empresa
const COLS_COBRANCA = "id, tipo, status, origem, valor, vencimento, data_emissao, created_at, documento_contraparte, contraparte, numero_documento, linha_digitavel, aprovacao, arquivo_nome";

/** Contas a pagar recentes (ou sem vencimento) que ainda valem, para comparar com uma cobrança. */
const cobrancasRecentes = () => {
  const desde = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
  return lerTudo("fin_lancamentos", COLS_COBRANCA, (q) => q.eq("tipo", "pagar").neq("status", "cancelado").or(`vencimento.gte.${desde},vencimento.is.null`).order("id"));
};

async function paresDistintos(): Promise<Set<string>> {
  const ev = await lerTudo("fin_evidencias", "id, dados", (q) => q.eq("tipo", "duplicidade").eq("dados->>distintas", "true").order("id"));
  return new Set(ev.flatMap((e) => (e.dados?.pares ?? []) as string[]));
}

/** Tira lançamentos da fila e dos totais sem apagar: ficam cancelados, com o motivo e a situação anterior. */
export async function separarLancamentos(ids: string[], tipo: TipoSeparado, motivo: string, userId: string | null, duplicadoDe: string | null = null) {
  const { data: ls, error } = await db.from("fin_lancamentos").select("id, tipo, status, valor, contraparte, fornecedor_id, vencimento, origem, aprovacao").in("id", ids);
  if (error) throw new Error(error.message);
  if ((ls || []).some((l: any) => l.tipo !== "pagar")) throw new Error("Só contas a pagar podem ser separadas.");
  if ((ls || []).some((l: any) => l.status === "pago")) throw new Error("Há conta já paga na seleção. Desfaça a baixa antes de separar.");
  let total = 0;
  for (const l of (ls || []).filter((x: any) => x.status === "aberto")) {
    const { data: ok, error: e } = await db.from("fin_lancamentos").update({
      status: "cancelado", separado_tipo: tipo, separado_motivo: motivo, separado_status: "aberto", separado_por: userId, separado_em: new Date().toISOString(), duplicado_de: duplicadoDe,
    }).eq("id", l.id).eq("status", "aberto").select("id");
    if (e) throw new Error(e.message);
    if (!ok?.length) continue;
    total++;
    // Quem apontava para este passa a apontar para o que ficou.
    if (duplicadoDe) await db.from("fin_lancamentos").update({ duplicado_de: duplicadoDe }).eq("duplicado_de", l.id);
    await evidencia({
      fornecedor_id: l.fornecedor_id, lancamento_id: l.id, tipo: tipo === "duplicado" ? "duplicidade" : tipo === "suspeito" ? "risco_golpe" : "separado", user_id: userId,
      titulo: `Separada da fila: ${SEPARADO_LABEL[tipo]}`, descricao: `${l.contraparte ?? "?"} ${brl(l.valor)} — ${motivo}`,
      dados: { valor: l.valor, vencimento: l.vencimento, origem: l.origem, aprovacao: l.aprovacao, duplicado_de: duplicadoDe },
    });
  }
  return total;
}

/** Junta cópias em um lançamento só: o que fica herda o boleto, o PDF e a categoria que faltarem. */
export async function juntarCobrancas(principalId: string, copiaIds: string[], motivo: string, userId: string | null) {
  const ids = copiaIds.filter((i) => i !== principalId);
  const { data: ls, error } = await db.from("fin_lancamentos").select("*").in("id", [principalId, ...ids]);
  if (error) throw new Error(error.message);
  const principal = (ls || []).find((l: any) => l.id === principalId);
  if (!principal || principal.tipo !== "pagar" || principal.status === "cancelado") throw new Error("A conta que ficaria valendo não está mais ativa. Atualize a tela.");
  const copias = (ls || []).filter((l: any) => l.id !== principalId && l.status === "aberto");
  if (!copias.length) return 0;
  const completa = completarPrincipal(principal, copias);
  if (Object.keys(completa).length) {
    const { error: e } = await db.from("fin_lancamentos").update(completa).eq("id", principalId);
    if (e) throw new Error(e.message);
  }
  const total = await separarLancamentos(copias.map((c: any) => c.id), "duplicado", motivo, userId, principalId);
  await evidencia({
    fornecedor_id: principal.fornecedor_id, lancamento_id: principalId, tipo: "duplicidade", user_id: userId, titulo: "Cobranças repetidas juntadas",
    descricao: `${principal.contraparte ?? "?"} ${brl(principal.valor)}: ${total} lançamento(s) da mesma conta saíram da fila.`, dados: { copias: copias.map((c: any) => c.id), completado: completa },
  });
  return total;
}

/** Ao aprovar uma conta, as cópias certas dela (mesmo boleto ou mesma nota e valor) saem da fila junto. */
async function juntarCertas(id: string, userId: string | null) {
  const [todas, distintas] = await Promise.all([cobrancasRecentes(), paresDistintos()]);
  const l = todas.find((x) => x.id === id);
  if (!l) return 0;
  const copias = todas.filter((x) => x.status === "aberto" && x.aprovacao !== "aprovado" && !distintas.has(parDistinto(x.id, id)) && mesmaCobranca(x, l)?.certeza === "certa");
  return copias.length ? juntarCobrancas(id, copias.map((c) => c.id), "Mesma conta já aprovada.", userId) : 0;
}

/** Registra que as contas de um grupo são diferentes, para o aviso não voltar. */
export async function marcarDistintas(ids: string[], userId: string) {
  const pares = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => parDistinto(a, b)));
  await evidencia({ tipo: "duplicidade", user_id: userId, titulo: "Contas conferidas como diferentes", descricao: `${ids.length} lançamentos parecidos não são repetidos.`, dados: { distintas: true, pares } });
  return { ok: true };
}

export async function devolverSeparado(id: string, userId: string) {
  const { data: l } = await db.from("fin_lancamentos").select("id, status, valor, contraparte, fornecedor_id, separado_tipo, separado_motivo, separado_status, duplicado_de, bomcontrole_dados").eq("id", id).maybeSingle();
  if (!l?.separado_tipo || l.status !== "cancelado") throw new Error("Este lançamento não está separado.");
  const { error } = await db.from("fin_lancamentos").update({
    status: l.separado_status ?? "aberto", separado_tipo: null, separado_motivo: null, separado_status: null, separado_por: null, separado_em: null, duplicado_de: null,
    // Decisão de quem conferiu: a atualização do Bom Controle não tira esta conta de novo.
    ...(l.separado_tipo === "fora_bc" ? { bomcontrole_dados: { ...(l.bomcontrole_dados ?? {}), manter: true } } : {}),
  }).eq("id", id);
  if (error) throw new Error(error.message);
  if (l.duplicado_de) await marcarDistintas([id, l.duplicado_de], userId);
  await evidencia({ fornecedor_id: l.fornecedor_id, lancamento_id: id, tipo: "separado", user_id: userId, titulo: "Devolvida para a fila", descricao: `${l.contraparte ?? "?"} ${brl(l.valor)} (estava como: ${SEPARADO_LABEL[l.separado_tipo as TipoSeparado]}).`, dados: { motivo_anterior: l.separado_motivo } });
  return { ok: true };
}

// ------------------------------------------------------------------ e-mail do financeiro
type Leitura = { contraparte: string | null; documento_contraparte: string | null; descricao: string | null; valor: number; valor_bruto: number | null; data_emissao: string | null; vencimento: string | null; tipo_documento: string | null; numero_documento: string | null; linha_digitavel: string | null; categoria: string | null; empresa: string | null; natureza?: string | null; pagador_nome?: string | null; pagador_documento?: string | null; confianca: number };

async function lerComIA(base64: string, mime: string, nome: string, categorias: string[], empresas: any[]): Promise<Leitura | null> {
  const { iaChat, iaConfigurada } = await import("@/lib/ia.server");
  if (!iaConfigurada()) return null;
  const { limparJson } = await import("@/lib/ia-anthropic");
  const { promptLeitura, normalizarLeitura } = await import("@/lib/finance.functions");
  const r = await iaChat({
    recurso: "financeiro_email",
    nivel: "rapido",
    modeloLovable: "google/gemini-2.5-flash",
    json: true,
    mensagens: [
      { role: "system", content: promptLeitura(categorias, empresas) },
      { role: "user", content: [{ type: "text", text: `Arquivo: ${nome} (recebido por e-mail no financeiro)` }, { type: "image_url", image_url: { url: `data:${mime};base64,${base64}` } }] },
    ],
  });
  if (!r.ok) return null;
  try { return normalizarLeitura(JSON.parse(limparJson(r.texto || "{}")), categorias) as Leitura; } catch { return null; }
}

const ext = (n: string) => n.toLowerCase().split(".").pop() || "";
const mimeDe = (n: string, ct: string) => (ext(n) === "pdf" ? "application/pdf" : ext(n) === "png" ? "image/png" : ext(n) === "webp" ? "image/webp" : /jpe?g/.test(ext(n)) ? "image/jpeg" : ct);
const nomeSeguro = (n: string) => n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-100);

export async function lerEmailFinanceiro(limiteMs = 50_000) {
  const inicio = Date.now();
  const { data: cfg } = await db.from("fin_email_config").select("*").eq("id", 1).maybeSingle();
  if (!cfg?.ativo) return { ok: false, motivo: "Leitura do e-mail desligada (Financeiro › Aprovações › E-mail).", lidos: 0, lancados: 0 };
  const { getOutlookProfile, listMessagesSince, listFileAttachments } = await import("@/lib/outlook.server");
  const me = await getOutlookProfile(cfg.connection_key);
  const ctx = { connectionKey: cfg.connection_key, mailbox: cfg.mailbox, connectedEmail: me.mail || me.userPrincipalName || null };
  const { data: ult } = await db.from("fin_email_mensagens").select("recebido_em").order("recebido_em", { ascending: false }).limit(1).maybeSingle();
  const desde = ult?.recebido_em && ult.recebido_em > cfg.ler_desde ? ult.recebido_em : cfg.ler_desde;
  const msgs = await listMessagesSince(ctx, desde, 30);

  const [fornecedores, { data: cats }, { data: emps }] = await Promise.all([
    lerTudo("fin_fornecedores", "*"),
    db.from("fin_categorias").select("id, nome").eq("ativo", true),
    db.from("fin_empresas").select("id, codigo, nome, cnpj").eq("principal", true),
  ]);
  const nomesCat = (cats || []).map((c: any) => c.nome);
  const nossosCnpj = new Set((emps || []).map((e: any) => soDigitos(e.cnpj)).filter(Boolean));
  let lidos = 0, lancados = 0, ignorados = 0, erros = 0, repetidas = 0, separadas = 0;
  const [existentes, distintas] = await Promise.all([cobrancasRecentes(), paresDistintos()]);

  for (const m of msgs) {
    if (Date.now() - inicio > limiteMs) break;
    const { data: ja } = await db.from("fin_email_mensagens").select("id").eq("message_id", m.id).maybeSingle();
    if (ja) continue;
    lidos++;
    const remetente = m.from?.emailAddress?.address ?? null;
    const registro = { message_id: m.id, remetente, assunto: m.subject ?? null, recebido_em: m.receivedDateTime ?? null };
    try {
      const anexos = (await listFileAttachments(ctx, m.id)).filter((a) => ["pdf", "xml", "png", "jpg", "jpeg", "webp"].includes(ext(a.name)) && !(a.isInline && a.size < 30_000));
      const notas: NotaXml[] = [];
      const tributosDaNota = new Map<NotaXml, TributosRtc>();
      for (const a of anexos.filter((x) => ext(x.name) === "xml")) {
        const texto = Buffer.from(a.contentBytes, "base64").toString("utf8");
        const n = lerXmlNota(texto);
        if (n) {
          notas.push(n);
          const t = lerTributosRtc(texto);
          if (t) tributosDaNota.set(n, t);
        }
      }
      // Boleto e PDF antes de imagem: imagem costuma ser assinatura do e-mail.
      const prioridade = (n: string) => (/boleto|fatura|cobran/i.test(n) ? 2 : 0) + (ext(n) === "pdf" ? 1 : 0);
      const docs = anexos.filter((x) => ext(x.name) !== "xml").sort((a, b) => prioridade(b.name) - prioridade(a.name));
      if (!notas.length && !docs.length) {
        await db.from("fin_email_mensagens").insert({ ...registro, status: "ignorado", anexos: anexos.length, motivo: "sem nota, boleto ou fatura em anexo" });
        ignorados++; continue;
      }
      const nota = notas.find((n) => !n.destinatario_cnpj || !nossosCnpj.size || nossosCnpj.has(n.destinatario_cnpj)) ?? notas[0] ?? null;
      const leitura = docs[0] ? await lerComIA(docs[0].contentBytes, mimeDe(docs[0].name, docs[0].contentType), docs[0].name, nomesCat, emps || []) : null;
      const triagem = triarDocumento({
        natureza: leitura?.natureza ?? null, emitente: nota?.emitente_cnpj || leitura?.documento_contraparte || null,
        pagador: nota?.destinatario_cnpj || leitura?.pagador_documento || null, pagadorNome: leitura?.pagador_nome,
        valor: leitura?.valor || nota?.valor || 0, tipoDocumento: leitura?.tipo_documento ?? null,
        soImagem: docs.length > 0 && docs.every((d) => ext(d.name) !== "pdf"), lido: !!leitura, temXml: !!nota, nossosCnpj: nossosCnpj as Set<string>,
      });
      if (triagem.acao === "ignorar") {
        await db.from("fin_email_mensagens").insert({ ...registro, status: "ignorado", anexos: anexos.length, motivo: triagem.motivo });
        ignorados++; continue;
      }
      const docForn = nota?.emitente_cnpj || soDigitos(leitura?.documento_contraparte) || null;
      const forn = acharFornecedor(fornecedores, docForn, remetente);
      const valor = leitura?.valor || nota?.vencimentos[0]?.valor || nota?.valor || 0;
      const vencimento = leitura?.vencimento || nota?.vencimentos[0]?.data || null;
      // Valor integral: XML das notas para nós; sem XML que feche, lê os PDFs das notas (só de fornecedor cadastrado).
      const notasXml = notas.filter((n) => !n.destinatario_cnpj || !nossosCnpj.size || nossosCnpj.has(n.destinatario_cnpj)).map((n) => ({ numero: n.numero, valor: n.valor_bruto }));
      let valorBruto = valorIntegral(notasXml, valor);
      if (valorBruto == null && forn) {
        const lidas = leitura?.valor_bruto ? [{ numero: leitura.numero_documento, valor: leitura.valor_bruto }] : [];
        const pdfs = docs.slice(1).filter((d) => ext(d.name) === "pdf" && !/boleto|bol_|cobran/i.test(d.name)).slice(0, 3);
        for (const d of pdfs) {
          if (Date.now() - inicio > limiteMs) break;
          const n = await lerComIA(d.contentBytes, "application/pdf", d.name, nomesCat, emps || []);
          if (n?.valor_bruto) lidas.push({ numero: n.numero_documento, valor: n.valor_bruto });
        }
        valorBruto = valorIntegral(lidas, valor);
      }
      const linha = soDigitos(leitura?.linha_digitavel) || null;

      // Duplicadas: mesma nota ou mesmo boleto já lançados.
      if (nota?.chave) {
        const { data: d } = await db.from("fin_lancamentos").select("id").eq("nota_chave", nota.chave).maybeSingle();
        if (d) { await db.from("fin_email_mensagens").insert({ ...registro, status: "duplicado", anexos: anexos.length, lancamento_id: d.id, motivo: "nota já lançada" }); continue; }
      }
      if (linha && linha.length >= 44) {
        const d = existentes.find((x) => soDigitos(x.linha_digitavel) === linha);
        if (d) { await db.from("fin_email_mensagens").insert({ ...registro, status: "duplicado", anexos: anexos.length, lancamento_id: d.id, motivo: "boleto já lançado" }); continue; }
      }

      // Guarda os anexos no Financeiro.
      const pasta = `email/${(m.receivedDateTime || new Date().toISOString()).slice(0, 7)}/${soDigitos(m.receivedDateTime) || Date.now()}-${m.id.slice(-10).replace(/[^A-Za-z0-9]/g, "")}`;
      const caminhos: string[] = [];
      for (const a of anexos) {
        const path = `${pasta}/${nomeSeguro(a.name)}`;
        const { error } = await db.storage.from("fin-comprovantes").upload(path, Buffer.from(a.contentBytes, "base64"), { contentType: mimeDe(a.name, a.contentType), upsert: true });
        if (!error) caminhos.push(path);
      }
      const principal = caminhos.find((p) => docs[0] && p.endsWith(nomeSeguro(docs[0].name))) ?? caminhos[0] ?? null;
      const categoria = forn?.categoria_id ?? (cats || []).find((c: any) => c.nome === leitura?.categoria)?.id ?? null;
      const empresa = triagem.acao === "separar" ? null : forn?.empresa_id ?? (emps || []).find((e: any) => e.codigo === leitura?.empresa || (soDigitos(e.cnpj).length === 14 && soDigitos(e.cnpj).slice(0, 8) === soDigitos(nota?.destinatario_cnpj || leitura?.pagador_documento).slice(0, 8)))?.id ?? null;
      const comp = competenciaDaCobranca(nota?.emissao || leitura?.data_emissao || (m.receivedDateTime ?? "").slice(0, 10), forn?.competencia_ref ?? "anterior");

      const linhaLanc: Record<string, unknown> = {
        tipo: "pagar", origem: "email", email_message_id: m.id, fornecedor_id: forn?.id ?? null,
        empresa_id: empresa, categoria_id: categoria, pagador_documento: soDigitos(nota?.destinatario_cnpj || leitura?.pagador_documento) || null,
        contraparte: forn?.nome || nota?.emitente_nome || leitura?.contraparte || remetente,
        documento_contraparte: docForn, descricao: leitura?.descricao || m.subject || "Cobrança recebida por e-mail",
        valor, valor_bruto: valorBruto, data_emissao: nota?.emissao || leitura?.data_emissao || null, vencimento,
        competencia: comp ? `${comp}-01` : null,
        tipo_documento: linha ? "boleto" : nota ? "nota_fiscal" : leitura?.tipo_documento || "fatura",
        numero_documento: nota?.numero || leitura?.numero_documento || null, linha_digitavel: leitura?.linha_digitavel || null,
        ...(nota && tributosDaNota.get(nota) ? {
          rtc_base: tributosDaNota.get(nota)!.base, cbs_valor: tributosDaNota.get(nota)!.cbs, ibs_valor: tributosDaNota.get(nota)!.ibs,
          rtc_dados: { ...tributosDaNota.get(nota)!, itens: tributosDaNota.get(nota)!.itens.slice(0, 50) },
        } : {}),
        nota_chave: nota?.chave ?? null, arquivo_nome: principal?.split("/").pop() ?? null, arquivo_path: principal,
        ia_confianca: leitura?.confianca ?? (nota ? 1 : null), revisado: false,
        aprovacao: forn && forn.exige_aprovacao === false ? null : "pendente",
        observacao: `E-mail de ${remetente ?? "?"} em ${(m.receivedDateTime ?? "").slice(0, 16).replace("T", " ")}: "${m.subject ?? ""}". Anexos: ${caminhos.map((c) => c.split("/").pop()).join(", ")}${!forn ? ". Fornecedor não cadastrado: cadastre em Financeiro › Fornecedores para conferir a cobrança." : ""}`,
      };
      let { data: novo, error } = await db.from("fin_lancamentos").insert(linhaLanc).select("id").single();
      if (error && /rtc_|cbs_valor|ibs_valor/.test(error.message)) {
        // Migração 0080 ainda não aplicada: grava sem os campos de CBS/IBS.
        for (const c of ["rtc_base", "cbs_valor", "ibs_valor", "rtc_dados"]) delete linhaLanc[c];
        ({ data: novo, error } = await db.from("fin_lancamentos").insert(linhaLanc).select("id").single());
      }
      if (error) throw new Error(error.message);

      // Não é conta nossa, ou é a mesma conta que já está lançada: fica guardada, fora da fila.
      if (triagem.acao === "separar") {
        await separarLancamentos([novo.id], triagem.tipo, triagem.motivo, null);
        await db.from("fin_email_mensagens").insert({ ...registro, status: "ignorado", anexos: anexos.length, lancamento_id: novo.id, motivo: triagem.motivo });
        separadas++; continue;
      }
      const atual = { ...linhaLanc, id: novo.id, status: "aberto", created_at: new Date().toISOString() } as any;
      const suspeita = guiaSuspeita(atual);
      if (suspeita) await evidencia({ fornecedor_id: forn?.id ?? null, lancamento_id: novo.id, tipo: "risco_golpe", titulo: "Guia com sinal de golpe", descricao: suspeita, dados: { remetente } });
      const igual = suspeita ? undefined : existentes.find((x) => x.origem !== "bomcontrole" && !distintas.has(parDistinto(x.id, novo.id)) && mesmaCobranca(x, atual)?.certeza === "certa"
        // Conta já aprovada não recebe boleto novo sozinha: aí a decisão é de quem confere.
        && !(x.aprovacao === "aprovado" && linha && !soDigitos(x.linha_digitavel)));
      if (igual) {
        await juntarCobrancas(igual.id, [novo.id], `Mesma cobrança recebida de novo por e-mail (${mesmaCobranca(igual, atual)!.motivo}).`, null);
        if (linha && !igual.linha_digitavel) igual.linha_digitavel = atual.linha_digitavel;
        await db.from("fin_email_mensagens").insert({ ...registro, status: "duplicado", anexos: anexos.length, lancamento_id: igual.id, motivo: "mesma nota e valor já lançados" });
        repetidas++; continue;
      }
      existentes.push(atual);
      if (forn) await conferirLancamento(novo.id);
      const trib = nota ? tributosDaNota.get(nota) : undefined;
      if (trib?.divergencias.length) {
        await evidencia({
          fornecedor_id: forn?.id ?? null, lancamento_id: novo.id, tipo: "tributo_divergente",
          titulo: `CBS/IBS da nota ${nota?.numero ?? ""} não bate com base × alíquota`,
          descricao: resumoRtc(trib), dados: { divergencias: trib.divergencias, chave: nota?.chave ?? null },
        });
      }
      await db.from("fin_email_mensagens").insert({ ...registro, status: "lancado", anexos: anexos.length, lancamento_id: novo.id });
      lancados++;
    } catch (e: any) {
      erros++;
      await db.from("fin_email_mensagens").insert({ ...registro, status: "erro", motivo: String(e?.message ?? e).slice(0, 500) });
    }
  }
  const resumo = { em: new Date().toISOString(), lidos, lancados, ignorados, repetidas, separadas, erros, mais: msgs.length === 30 };
  await db.from("fin_email_config").update({ ultima_leitura_em: new Date().toISOString(), ultimo_resumo: resumo }).eq("id", 1);
  return { ok: true, ...resumo };
}

// ------------------------------------------------------------------ DDA
export async function importarDda(itens: ItemDda[], userId: string) {
  if (!itens.length) return { casados: 0, criados: 0, foraDoDda: 0 };
  const venc = itens.map((i) => i.vencimento!).filter(Boolean).sort();
  const lancs = await lerTudo("fin_lancamentos", "id, tipo, status, valor, vencimento, linha_digitavel, documento_contraparte, dda_chave, tipo_documento, fornecedor_id, contraparte, origem",
    (q) => q.eq("tipo", "pagar").gte("vencimento", venc[0]).lte("vencimento", venc[venc.length - 1]));
  const { casados, semCobranca, foraDoDda } = casarDda(itens, lancs);
  for (const { item, lanc } of casados) {
    if (lanc.dda_chave !== item.chave) await db.from("fin_lancamentos").update({ dda_chave: item.chave, ...(lanc.linha_digitavel || !item.linha ? {} : { linha_digitavel: item.linha }) }).eq("id", lanc.id);
  }
  const fornecedores = await lerTudo("fin_fornecedores", "*");
  let criados = 0;
  for (const it of semCobranca) {
    const { data: existe } = await db.from("fin_lancamentos").select("id").eq("dda_chave", it.chave).maybeSingle();
    if (existe) continue;
    const forn = acharFornecedor(fornecedores, it.documento, null);
    const { data: novo, error } = await db.from("fin_lancamentos").insert({
      tipo: "pagar", origem: "dda", dda_chave: it.chave, fornecedor_id: forn?.id ?? null, categoria_id: forn?.categoria_id ?? null, empresa_id: forn?.empresa_id ?? null,
      contraparte: forn?.nome || it.beneficiario || "Boleto do DDA", documento_contraparte: it.documento, descricao: "Boleto registrado no DDA",
      valor: it.valor, vencimento: it.vencimento, tipo_documento: "boleto", linha_digitavel: it.linha, revisado: false, aprovacao: "pendente",
      competencia: (() => { const c = competenciaDaCobranca(it.vencimento, forn?.competencia_ref ?? "anterior"); return c ? `${c}-01` : null; })(),
      observacao: "Boleto encontrado no DDA do banco sem cobrança recebida por e-mail. Confira antes de aprovar.",
    }).select("id").single();
    if (error) continue;
    criados++;
    await evidencia({ fornecedor_id: forn?.id ?? null, lancamento_id: novo.id, tipo: "dda_sem_cobranca", user_id: userId, titulo: "Boleto no DDA sem cobrança recebida", descricao: `${it.beneficiario || it.documento || "?"}: ${brl(it.valor)} vence ${it.vencimento?.split("-").reverse().join("/")}.`, dados: it });
    if (forn) await conferirLancamento(novo.id, userId);
  }
  for (const l of foraDoDda) {
    const { data: ja } = await db.from("fin_evidencias").select("id").eq("lancamento_id", l.id).eq("tipo", "boleto_fora_dda").maybeSingle();
    if (ja) continue;
    await evidencia({ fornecedor_id: l.fornecedor_id, lancamento_id: l.id, tipo: "boleto_fora_dda", user_id: userId, titulo: "Boleto não aparece no DDA",
      descricao: `${l.contraparte ?? "?"}: ${brl(l.valor)} vence ${l.vencimento?.split("-").reverse().join("/")}. Boleto ${l.origem === "email" ? "recebido por e-mail " : ""}que não está registrado no DDA do banco: confirme com o fornecedor antes de pagar (pode ser boleto falso).`,
      dados: { lancamento: l, periodo: { de: venc[0], ate: venc[venc.length - 1] } } });
  }
  return { casados: casados.length, criados, foraDoDda: foraDoDda.length };
}
