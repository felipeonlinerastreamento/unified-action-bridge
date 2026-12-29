import { createServerFn } from "@tanstack/react-start";
import { valorIntegral } from "@/lib/finance-fornecedores";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { dicasDoNomeArquivo, parseValorBR, TIPOS_DOCUMENTO } from "@/lib/finance";

/** Bloqueia no servidor quem não está na lista do Financeiro (fin_acesso). */
export async function assertFinance(supabase: any) {
  const { data, error } = await supabase.rpc("can_access_finance");
  if (error || data !== true) throw new Error("Você não tem acesso ao Financeiro.");
}

export type LeituraComprovante = {
  contraparte: string | null;
  documento_contraparte: string | null;
  descricao: string | null;
  valor: number;
  valor_bruto?: number | null;
  data_emissao: string | null;
  vencimento: string | null;
  tipo_documento: string | null;
  numero_documento: string | null;
  linha_digitavel: string | null;
  categoria: string | null;
  empresa: string | null;
  natureza?: "pagar" | "receber" | "informativo" | null;
  pagador_nome?: string | null;
  pagador_documento?: string | null;
  confianca: number;
};

export function promptLeitura(categorias: string[], empresas: { codigo: string; nome: string; cnpj?: string | null }[]) {
  return (
    "Você lê comprovantes fiscais e boletos de uma empresa brasileira (rastreamento veicular) e devolve os dados para o contas a pagar. " +
    "Responda SOMENTE um JSON com as chaves: contraparte (quem recebe: fornecedor/beneficiário/estabelecimento), documento_contraparte (CNPJ/CPF dele), " +
    "descricao (curta, ex.: 'Mensalidade plataforma', 'Almoço com cliente'), valor (número, valor total a pagar), valor_bruto (número, SÓ em nota fiscal: valor integral do serviço ou da nota ANTES dos impostos retidos, ex.: 'Valor da operação / serviço' ou 'Valor total do serviço', nunca o valor líquido; null em boleto), data_emissao (AAAA-MM-DD), vencimento (AAAA-MM-DD; " +
    "para cupom já pago use a data da compra), tipo_documento (um de: " + TIPOS_DOCUMENTO.map((t) => t.key).join(", ") + "), numero_documento, linha_digitavel, " +
    "categoria (exatamente um nome desta lista: " + categorias.join(" | ") + "), empresa (código do pagador: " +
    empresas.map((e) => `${e.codigo}=${e.nome}${e.cnpj ? ` CNPJ ${e.cnpj}` : ""}`).join("; ") + "; null se não der para saber ou se o pagador for outra empresa), " +
    "pagador_nome e pagador_documento (nome e CNPJ/CPF de quem o documento manda pagar: pagador, sacado, tomador ou destinatário, exatamente como está escrito; null se não aparecer), " +
    "natureza ('pagar' quando a nossa empresa deve pagar; 'receber' quando é cobrança, medição ou ordem de compra em que a nossa empresa é o fornecedor que recebe; 'informativo' quando não cobra nada: comunicado, recibo de declaração, relatório, assinatura de e-mail), " +
    "confianca (0 a 1). Use null para o que não estiver no documento. Restaurante ou lanchonete com cliente: 'Almoço com cliente' só se o documento indicar; senão 'Alimentação'."
  );
}

/** Normaliza a resposta da IA para o formato do lançamento. */
export function normalizarLeitura(raw: any, categorias: string[]): LeituraComprovante {
  const s = (v: any) => (v == null || v === "" ? null : String(v).trim());
  const data = (v: any) => {
    const t = s(v);
    if (!t) return null;
    const m = t.match(/^(\d{4})-(\d{2})-(\d{2})/) || t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (!m) return null;
    return m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`;
  };
  const cat = s(raw?.categoria);
  const catOk = cat ? categorias.find((c) => c.toLowerCase() === cat.toLowerCase()) ?? null : null;
  const tipo = s(raw?.tipo_documento);
  return {
    contraparte: s(raw?.contraparte),
    documento_contraparte: s(raw?.documento_contraparte),
    descricao: s(raw?.descricao),
    valor: Math.abs(parseValorBR(raw?.valor)),
    valor_bruto: Math.abs(parseValorBR(raw?.valor_bruto)) || null,
    data_emissao: data(raw?.data_emissao),
    vencimento: data(raw?.vencimento),
    tipo_documento: TIPOS_DOCUMENTO.some((t) => t.key === tipo) ? tipo : null,
    numero_documento: s(raw?.numero_documento),
    linha_digitavel: s(raw?.linha_digitavel),
    categoria: catOk,
    empresa: s(raw?.empresa),
    natureza: (["pagar", "receber", "informativo"] as const).find((n) => n === s(raw?.natureza)?.toLowerCase()) ?? null,
    pagador_nome: s(raw?.pagador_nome),
    pagador_documento: s(raw?.pagador_documento),
    confianca: Math.max(0, Math.min(1, Number(raw?.confianca) || 0)),
  };
}

/**
 * Lê um comprovante enviado ao bucket fin-comprovantes com a IA do sistema (modelo com visão)
 * e cria o lançamento a pagar como "A revisar".
 */
export const lerComprovanteUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ path: z.string().min(3).max(500), nome: z.string().max(300) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertFinance(supabase);

    const [{ data: cats }, { data: emps }] = await Promise.all([
      supabase.from("fin_categorias").select("id, nome").eq("ativo", true).order("ordem"),
      supabase.from("fin_empresas").select("id, codigo, nome, cnpj").eq("ativo", true),
    ]);
    const nomesCat = (cats || []).map((c: any) => c.nome);

    const { data: blob, error: dlErr } = await supabase.storage.from("fin-comprovantes").download(data.path);
    if (dlErr || !blob) throw new Error("Não consegui abrir o arquivo enviado.");
    const buf = Buffer.from(await blob.arrayBuffer());
    const lower = data.nome.toLowerCase();
    const mime = lower.endsWith(".pdf") ? "application/pdf" : lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";

    let leitura: LeituraComprovante = normalizarLeitura({}, nomesCat);
    const { iaChat, iaConfigurada } = await import("@/lib/ia.server");
    if (iaConfigurada()) {
      const { limparJson } = await import("@/lib/ia-anthropic");
      const r = await iaChat({
        recurso: "financeiro_comprovante",
        nivel: "rapido",
        modeloLovable: "google/gemini-2.5-flash",
        json: true,
        mensagens: [
          { role: "system", content: promptLeitura(nomesCat, emps || []) },
          {
            role: "user",
            content: [
              { type: "text", text: `Arquivo: ${data.nome}` },
              { type: "image_url", image_url: { url: `data:${mime};base64,${buf.toString("base64")}` } },
            ],
          },
        ],
      });
      if (r.ok) {
        try { leitura = normalizarLeitura(JSON.parse(limparJson(r.texto || "{}")), nomesCat); } catch { /* fica vazio para revisão manual */ }
      }
    }

    const dicas = dicasDoNomeArquivo(data.nome);
    const empresaCod = leitura.empresa || dicas.empresa;
    const empresa = (emps || []).find((e: any) => e.codigo === empresaCod);
    const categoria = (cats || []).find((c: any) => c.nome === leitura.categoria);

    const { data: novo, error } = await supabase
      .from("fin_lancamentos")
      .insert({
        tipo: "pagar",
        empresa_id: empresa?.id ?? null,
        categoria_id: categoria?.id ?? null,
        contraparte: leitura.contraparte || dicas.contraparte || null,
        documento_contraparte: leitura.documento_contraparte,
        descricao: leitura.descricao,
        valor: leitura.valor,
        valor_bruto: valorIntegral([{ numero: leitura.numero_documento, valor: leitura.valor_bruto ?? null }], leitura.valor),
        data_emissao: leitura.data_emissao,
        vencimento: leitura.vencimento,
        tipo_documento: leitura.tipo_documento || dicas.tipoDocumento || null,
        numero_documento: leitura.numero_documento,
        linha_digitavel: leitura.linha_digitavel,
        origem: "upload",
        arquivo_nome: data.nome,
        arquivo_path: data.path,
        ia_confianca: leitura.confianca,
        revisado: false,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: novo.id as string, leitura };
  });

/** Link temporário para abrir um comprovante do bucket. */
export const linkComprovante = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ path: z.string().min(3).max(500) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertFinance(supabase);
    const { data: signed, error } = await supabase.storage.from("fin-comprovantes").createSignedUrl(data.path, 600);
    if (error) throw new Error(error.message);
    return { url: signed.signedUrl as string };
  });

/**
 * Contexto financeiro para o Resumo IA (Relatórios). Só administradores que também estão na
 * lista do Financeiro. Os números são calculados aqui (não pela IA), a IA só redige.
 */
export const contextoFinanceiroIA = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: role } = await supabase.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle();
    if (!role) throw new Error("Consultas financeiras no Resumo IA são exclusivas de administradores.");
    await assertFinance(supabase);

    const F = await import("@/lib/finance");
    // Lançamentos em páginas de 1000 (limite do servidor), já que as faturas do GSystem aumentam o volume.
    const lerLancamentos = async () => {
      const todos: any[] = [];
      for (let de = 0; de < 50_000; de += 1000) {
        const { data: pg, error: e } = await supabase.from("fin_lancamentos").select("*").order("id").range(de, de + 999);
        if (e) return { data: null, error: e };
        todos.push(...(pg || []));
        if (!pg || pg.length < 1000) break;
      }
      return { data: todos, error: null };
    };
    const [{ data: lancs, error }, { data: cats }, { data: emps }] = await Promise.all([
      lerLancamentos(),
      supabase.from("fin_categorias").select("id, nome, tipo, grupo_dre, ordem"),
      supabase.from("fin_empresas").select("id, codigo, nome"),
    ]);
    if (error) throw new Error(error.message);
    const ls = (lancs || []) as any[];
    const categorias = (cats || []) as any[];
    const hoje = F.hojeSP();
    const brl = F.formatBRL;
    const dt = F.formatDataBR;
    const catNome = (id: string | null) => categorias.find((c) => c.id === id)?.nome ?? "Sem categoria";
    const empCod = (id: string | null) => (emps || []).find((e: any) => e.id === id)?.codigo ?? "—";

    // Meses do período (máx. 12)
    const meses: string[] = [];
    let m = F.mesDe(data.dateFrom);
    const fim = F.mesDe(data.dateTo);
    while (m <= fim && meses.length < 12) {
      meses.push(m);
      const [y, mo] = m.split("-").map(Number);
      m = `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, "0")}-01`;
    }
    const linhasDre = (regime: "competencia" | "caixa") => {
      const d = F.calcularDreMensal(ls, categorias, meses, regime);
      const cab = `| Grupo | ${meses.map((x) => x.slice(0, 7)).join(" | ")} | Total |`;
      const sep = `|---|${meses.map(() => "---:").join("|")}|---:|`;
      const rows = d.linhas.map((l) => `| ${l.tipo === "receita" ? "(+)" : "(−)"} ${l.grupo} | ${l.valores.map(brl).join(" | ")} | ${brl(l.total)} |`);
      const tot = (arr: number[], nome: string) => `| **${nome}** | ${arr.map(brl).join(" | ")} | ${brl(arr.reduce((a, b) => a + b, 0))} |`;
      return [cab, sep, ...rows, tot(d.receitas, "Receitas"), tot(d.despesas, "Despesas"), tot(d.resultado, "Resultado")].join("\n");
    };

    const noPeriodo = (iso: string | null) => !!iso && iso >= data.dateFrom && iso <= data.dateTo;
    const pagar = ls.filter((l) => l.tipo === "pagar" && l.status === "aberto");
    const receber = ls.filter((l) => l.tipo === "receber" && l.status === "aberto");
    const vencidosPagar = pagar.filter((l) => F.statusVisivel(l, hoje) === "vencido");
    const inad = F.listarInadimplentes(ls, hoje);
    const soma = (arr: any[]) => arr.reduce((s, l) => s + Number(l.valor || 0), 0);

    const gastosCat = new Map<string, number>();
    const fornecedores = new Map<string, number>();
    for (const l of ls) {
      if (l.tipo !== "pagar" || l.status === "cancelado" || !noPeriodo(l.competencia ? l.competencia : l.vencimento)) continue;
      gastosCat.set(catNome(l.categoria_id), (gastosCat.get(catNome(l.categoria_id)) ?? 0) + Number(l.valor || 0));
      const f = l.contraparte || "Sem fornecedor";
      fornecedores.set(f, (fornecedores.get(f) ?? 0) + Number(l.valor || 0));
    }
    const top = (mp: Map<string, number>, n: number) => [...mp.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `- ${k}: ${brl(v)}`).join("\n");
    const lista = (arr: any[], n: number) =>
      arr.sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento))).slice(0, n)
        .map((l) => `- ${dt(l.vencimento)} · ${l.contraparte ?? l.descricao ?? "—"} · ${catNome(l.categoria_id)} · ${empCod(l.empresa_id)} · ${brl(l.valor)}`).join("\n");

    const d30 = new Date(`${hoje}T12:00:00Z`); d30.setUTCDate(d30.getUTCDate() + 30);
    const fluxo = F.fluxoDeCaixa(ls, "semana", 0, hoje, d30.toISOString().slice(0, 10));

    const texto = [
      `## Dados financeiros (calculados pelo sistema em ${dt(hoje)}; período pedido: ${dt(data.dateFrom)} a ${dt(data.dateTo)})`,
      `Lançamentos no sistema: ${ls.length}. A revisar (lidos de comprovantes e ainda não conferidos): ${ls.filter((l) => !l.revisado).length}.`,
      `\n### DRE por competência\n${linhasDre("competencia")}`,
      `\n### DRE por caixa (só pagos/recebidos)\n${linhasDre("caixa")}`,
      `\n### Contas a pagar em aberto: ${pagar.length} · ${brl(soma(pagar))} (vencidas: ${vencidosPagar.length} · ${brl(soma(vencidosPagar))})\n${lista([...pagar], 40) || "- nenhuma"}`,
      `\n### Contas a receber em aberto: ${receber.length} · ${brl(soma(receber))}\n${lista([...receber], 40) || "- nenhuma"}`,
      `\n### Clientes inadimplentes (a receber vencido): ${inad.length} · ${brl(inad.reduce((s, i) => s + i.valor, 0))}\n` +
        (inad.slice(0, 50).map((i) => `- ${i.cliente}${i.documento ? ` (${i.documento})` : ""}: ${i.qtd} título(s), ${brl(i.valor)}, mais antigo ${dt(i.maisAntigo)} (${i.diasAtraso} dias)`).join("\n") || "- nenhum"),
      `\n### Gastos por categoria no período\n${top(gastosCat, 20) || "- nenhum"}`,
      `\n### Maiores fornecedores no período\n${top(fornecedores, 10) || "- nenhum"}`,
      `\n### Fluxo de caixa projetado (próximos 30 dias, por semana)\n${fluxo.map((p) => `- semana de ${dt(p.periodo)}: entradas ${brl(p.entradas)}, saídas ${brl(p.saidas)}`).join("\n") || "- sem vencimentos"}`,
      `\nObservação: inadimplência considera as contas a receber do Financeiro, que incluem as faturas importadas do GSystem (origem "gsystem").`,
    ].join("\n");
    return { texto };
  });

/**
 * Importa as faturas do GSystem para Contas a receber (um lote por chamada; a tela chama de novo
 * até `concluido`). Só quem está na lista do Financeiro.
 */
export const sincronizarFaturasGsystem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    await assertFinance(supabase);
    const { syncFaturasGsystem } = await import("@/lib/finance-gsystem-sync.server");
    return syncFaturasGsystem(40_000);
  });

// ----- Bom Controle (importação pela API) ------------------------------------------

export const integracaoBomControle = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    await assertFinance(supabase);
    const { situacaoBomControle, testarBomControle } = await import("@/lib/finance-bomcontrole.server");
    const s = await situacaoBomControle();
    // Com a importação em segundo plano rodando, não gasta consulta da API só para testar a chave.
    const { data: sync } = await (supabase as any).from("fin_bomcontrole_sync").select("ativo").eq("id", 1).maybeSingle();
    if (s.configurado && sync?.ativo) return { ...s, conectado: true, erro: null };
    const teste = s.configurado ? await testarBomControle() : null;
    return { ...s, conectado: !!teste?.ok, erro: teste?.erro ?? null };
  });

export const salvarChaveBomControleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ chave: z.string().trim().max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const { salvarChaveBomControle, testarBomControle } = await import("@/lib/finance-bomcontrole.server");
    await salvarChaveBomControle(data.chave, userId);
    if (!data.chave) return { ok: false, erro: null };
    const t = await testarBomControle();
    return { ok: t.ok, erro: t.erro };
  });

export const importarBomControleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    pagina: z.number().int().min(1).max(10_000),
    gravar: z.boolean(),
    incluirClientesGsystem: z.boolean().default(false),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const { processarPaginaBomControle } = await import("@/lib/finance-bomcontrole.server");
    return processarPaginaBomControle({ ...data, userId });
  });

export const registrarImportacaoBomControleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    de: z.string(), ate: z.string(), novos: z.number(), atualizados: z.number(),
    ignoradosGsystem: z.number(), ignoradosOutros: z.number(), totalPagar: z.number(), totalReceber: z.number(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const { registrarImportacao } = await import("@/lib/finance-bomcontrole.server");
    await registrarImportacao({ ...data, userId });
    return { ok: true };
  });

// ----- Inadimplência ---------------------------------------------------------------

export const atualizarClientesFinanceiroFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    await assertFinance(supabase);
    const { atualizarClientesFinanceiro } = await import("@/lib/finance-inadimplencia.server");
    return atualizarClientesFinanceiro();
  });

export const reguaCobrancaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ simular: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertFinance(supabase);
    const { executarReguaCobranca } = await import("@/lib/finance-inadimplencia.server");
    return executarReguaCobranca({ simular: data.simular, manual: true, limite: 60 });
  });

export const enviarCobrancaClienteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    documento: z.string().min(11).max(20),
    whatsapp: z.boolean(),
    email: z.boolean(),
    texto: z.string().max(4000).optional().nullable(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const { enviarCobrancaCliente } = await import("@/lib/finance-inadimplencia.server");
    return enviarCobrancaCliente(data.documento, { whatsapp: data.whatsapp, email: data.email }, userId, data.texto);
  });
// ----- Anexo do lançamento (bucket + Google Drive) ------------------------------------

/**
 * Anexa um arquivo a um lançamento: guarda no bucket fin-comprovantes (sempre) e envia ao Google Drive
 * na pasta "00-Comprovantes Gerais" › mês (quando o Drive estiver conectado). Se o Drive falhar, o anexo
 * continua no sistema e a resposta traz o aviso.
 */
export const anexarArquivoLancamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    lancamentoId: z.string().uuid(),
    nome: z.string().min(1).max(300),
    mime: z.string().max(120),
    base64: z.string().min(10).max(20_000_000),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertFinance(supabase);
    const { data: l, error } = await supabase.from("fin_lancamentos")
      .select("id, contraparte, tipo_documento, data_emissao, vencimento, drive_file_id").eq("id", data.lancamentoId).maybeSingle();
    if (error || !l) throw new Error("Lançamento não encontrado.");
    const bytes = Uint8Array.from(Buffer.from(data.base64, "base64"));
    if (bytes.length > 15 * 1024 * 1024) throw new Error("Arquivo maior que 15 MB.");
    const { nomeArquivoAnexo, pastaDoMes, PASTA_COMPROVANTES_PADRAO } = await import("@/lib/finance-anexo");
    const dataRef = l.data_emissao || l.vencimento || hojeSPServidor();
    const nome = nomeArquivoAnexo({ contraparte: l.contraparte, tipoDocumento: l.tipo_documento, data: dataRef, nomeOriginal: data.nome, mime: data.mime });
    const mime = data.mime || "application/octet-stream";

    const path = `anexos/${l.id}/${Date.now()}_${nome}`;
    const up = await supabase.storage.from("fin-comprovantes").upload(path, bytes, { contentType: mime, upsert: false });
    if (up.error) throw new Error(`Não foi possível guardar o arquivo: ${up.error.message}`);
    const atualizar: any = { arquivo_nome: nome, arquivo_path: path };

    let drive: { id: string; url: string } | null = null;
    let aviso: string | null = null;
    try {
      const g = await import("@/lib/google-drive.server");
      if (!g.driveConfigurado()) throw new Error("Google Drive não está conectado ao sistema.");
      const raiz = process.env.FIN_DRIVE_PASTA_ID || PASTA_COMPROVANTES_PADRAO;
      const pasta = await g.pastaDrive(raiz, pastaDoMes(dataRef));
      drive = await g.enviarArquivoDrive(pasta, nome, mime, bytes);
      atualizar.arquivo_url = drive.url;
      if (!l.drive_file_id) atualizar.drive_file_id = drive.id;
    } catch (e: any) {
      aviso = `Arquivo salvo no sistema, mas não foi para o Google Drive: ${String(e?.message ?? e).slice(0, 200)}`;
    }
    const { error: e2 } = await supabase.from("fin_lancamentos").update(atualizar).eq("id", l.id);
    if (e2) throw new Error(e2.message);
    return { nome, drive: !!drive, url: drive?.url ?? null, pasta: pastaDoMes(dataRef), aviso };
  });

function hojeSPServidor() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

// ----- Bom Controle em segundo plano ----------------------------------------
export const iniciarBomControleFundoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ incluirClientesGsystem: z.boolean().default(false) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const { iniciarImportacaoSegundoPlano } = await import("@/lib/finance-bomcontrole.server");
    return iniciarImportacaoSegundoPlano({ incluirClientesGsystem: data.incluirClientesGsystem, userId });
  });

export const pararBomControleFundoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFinance((context as any).supabase);
    const { pararImportacaoSegundoPlano } = await import("@/lib/finance-bomcontrole.server");
    await pararImportacaoSegundoPlano();
    return { ok: true };
  });
