/**
 * Auditoria das medições de fornecedores (plataformas e chips): parâmetros e pendências, leitura da base
 * de custos e da medição, pro-rata e conferência item a item contra preços e cadastro.
 * Regras puras, testadas em finance-auditoria.test.ts. Nada aqui presume regra não informada: vira pendência.
 */
export type Prorata = "dias_mes" | "mes_30" | "ciclo" | "sem_prorata";
export type Identificador = "serie" | "iccid" | "placa";
export type ParametrosAuditoria = {
  tipo: "plataforma" | "chip" | "outro" | null;
  /** Nome no GSystem: plataforma do equipamento ou fornecedor do chip. */
  alvo: string | null;
  identificador: Identificador | null;
  ciclo_inicio: number | null;
  ciclo_fim: number | null;
  prorata: Prorata | null;
  ativacao_cobra: boolean | null;
  cancelamento_cobra: boolean | null;
  manda_itens: boolean | null;
  /** Pendências marcadas como "não se aplica". */
  dispensados: string[];
};
export type Tarifa = { id?: string; fornecedor_id?: string; servico: string; valor_min: number; valor_max: number; vigencia_inicio: string | null; vigencia_fim: string | null; observacao?: string | null };

export const PRORATA_LABEL: Record<Prorata, string> = {
  dias_mes: "Dias corridos do mês", mes_30: "Mês comercial de 30 dias", ciclo: "Dias do ciclo do fornecedor", sem_prorata: "Não faz pro-rata (cobra cheio)",
};
export const IDENTIFICADOR_LABEL: Record<Identificador, string> = { serie: "Série ou IMEI", iccid: "ICCID ou número da linha", placa: "Placa" };

const r2 = (n: number) => Math.round(n * 100) / 100;
const semAcento = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const dia = (v: unknown) => { const n = Number(v); return v !== null && v !== "" && Number.isInteger(n) && n >= 1 && n <= 31 ? n : null; };
const bool = (v: unknown) => (typeof v === "boolean" ? v : null);

export function lerParametros(raw: any): ParametrosAuditoria {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    tipo: ["plataforma", "chip", "outro"].includes(r.tipo) ? r.tipo : null,
    alvo: String(r.alvo ?? "").trim() || null,
    identificador: r.identificador in IDENTIFICADOR_LABEL ? r.identificador : null,
    ciclo_inicio: dia(r.ciclo_inicio), ciclo_fim: dia(r.ciclo_fim),
    prorata: r.prorata in PRORATA_LABEL ? r.prorata : null,
    ativacao_cobra: bool(r.ativacao_cobra), cancelamento_cobra: bool(r.cancelamento_cobra), manda_itens: bool(r.manda_itens),
    dispensados: Array.isArray(r.dispensados) ? r.dispensados.filter((x: unknown) => typeof x === "string") : [],
  };
}

// ------------------------------------------------------------------ pendências
export type Pendencia = { chave: string; titulo: string; impede: string; quem: "Financeiro" | "Fornecedor" };
export type FornecedorAuditado = { id: string; nome: string; documento: string | null; dia_vencimento: number | null; ativo?: boolean; auditoria: ParametrosAuditoria };

/** Tudo o que falta para auditar o fornecedor. Não impede as conferências que já são possíveis. */
export function pendenciasDoFornecedor(f: FornecedorAuditado, tarifas: Tarifa[], ultimaMedicao: string | null, mesEsperado: string): Pendencia[] {
  const a = f.auditoria;
  const out: Pendencia[] = [];
  const add = (falta: boolean, chave: string, titulo: string, impede: string, quem: Pendencia["quem"] = "Financeiro") => { if (falta && !a.dispensados.includes(chave)) out.push({ chave, titulo, impede, quem }); };
  add(!f.documento, "documento", "CNPJ", "Reconhecer a nota do fornecedor no e-mail e no DDA");
  add(!f.dia_vencimento, "vencimento", "Dia do vencimento", "Avisar cobrança que não chegou");
  add(a.ciclo_inicio == null || a.ciclo_fim == null, "ciclo", "Ciclo de cobrança (dia inicial e final)", "Saber o período certo da medição");
  add(!tarifas.length, "preco", "Preço", "Conferir o valor de cada item");
  add(tarifas.some((t) => !t.vigencia_inicio), "vigencia", "Início de vigência dos preços", "Usar o preço certo em cada mês e detectar reajuste antecipado");
  if (a.tipo !== "outro") {
    add(!a.tipo || !a.alvo, "alvo", "Nome do fornecedor no GSystem", "Comparar com o cadastro");
    add(!a.identificador, "identificador", "Como o fornecedor identifica o item (série, ICCID ou placa)", "Ligar o item cobrado ao cadastro");
    add(!a.prorata, "prorata", "Regra de pro-rata", "Conferir item que entrou ou saiu no meio do ciclo");
    if (a.prorata !== "sem_prorata") {
      add(a.ativacao_cobra == null, "ativacao", "O dia da ativação é cobrado?", "Contar os dias do pro-rata");
      add(a.cancelamento_cobra == null, "cancelamento", "O dia do cancelamento é cobrado?", "Contar os dias do pro-rata");
    }
    add(a.manda_itens !== true, "itens", "Medição item a item em planilha", "Conferir equipamento por equipamento", "Fornecedor");
    if (a.manda_itens === true) add(!ultimaMedicao || ultimaMedicao.slice(0, 7) < mesEsperado, `medicao-${mesEsperado}`, `Medição de ${mesEsperado.split("-").reverse().join("/")}`, "Fechar a conferência do mês", "Fornecedor");
  }
  return out;
}

// ------------------------------------------------------------------ período e pro-rata
const iso = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d)).toISOString().slice(0, 10);
const ultimoDia = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000) + 1;

/** Período cobrado na competência. Ciclo que vira o mês (ex.: 18 a 17) termina na competência. Sem ciclo = mês civil. */
export function periodoDaCompetencia(mes: string, inicio: number | null, fim: number | null): { de: string; ate: string; presumido: boolean } {
  const [y, m] = mes.split("-").map(Number);
  const m0 = m - 1;
  if (inicio == null || fim == null) return { de: iso(y, m0, 1), ate: iso(y, m0, ultimoDia(y, m0)), presumido: true };
  // Dia 30/31 no fim = último dia do mês.
  const ate = iso(y, m0, fim >= 30 ? ultimoDia(y, m0) : Math.min(fim, ultimoDia(y, m0)));
  if (inicio <= fim && !(inicio === fim && inicio > 1)) return { de: iso(y, m0, inicio), ate, presumido: false };
  const ant = new Date(Date.UTC(y, m0 - 1, 1));
  return { de: iso(ant.getUTCFullYear(), ant.getUTCMonth(), Math.min(inicio, ultimoDia(ant.getUTCFullYear(), ant.getUTCMonth()))), ate, presumido: false };
}

/** Valor proporcional. Sem regra informada devolve null (não presume). */
export function valorProrata(mensal: number, dias: number, regra: Prorata | null, periodo: { de: string; ate: string }): number | null {
  if (!regra) return null;
  if (regra === "sem_prorata") return r2(mensal);
  const [y, m] = periodo.ate.split("-").map(Number);
  const divisor = regra === "mes_30" ? 30 : regra === "ciclo" ? diasEntre(periodo.de, periodo.ate) : ultimoDia(y, m - 1);
  return r2(Math.min(mensal, (mensal / divisor) * dias));
}

export const tarifasVigentes = (ts: Tarifa[], de: string, ate: string) => ts.filter((t) => (!t.vigencia_inicio || t.vigencia_inicio <= ate) && (!t.vigencia_fim || t.vigencia_fim >= de));

// ------------------------------------------------------------------ leitura de valores
const numeroBr = (s: string) => Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s);
const numeros = (s: string) => (s.match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/g) ?? []).map(numeroBr).filter(Number.isFinite);

/** "R$ 11 a R$ 12,40" → 11 a 12,40; número → o próprio valor. */
export function lerFaixa(v: unknown): { min: number; max: number; texto: string | null } | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? { min: v, max: v, texto: null } : null;
  const ns = numeros(String(v ?? ""));
  if (!ns.length) return null;
  return { min: Math.min(...ns), max: Math.max(...ns), texto: ns.length > 1 ? String(v).trim() : null };
}
export function lerValor(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = String(v ?? "").trim();
  const ns = numeros(t);
  return ns.length === 1 ? (/^\s*(R\$\s*)?-|^\(/.test(t) ? -ns[0] : ns[0]) : null;
}

// ------------------------------------------------------------------ base de custos (planilha do financeiro)
export type FornecedorBase = { nome: string; tipo: "plataforma" | "chip"; ciclo_inicio: number | null; ciclo_fim: number | null; dia_vencimento: number | null; tarifas: { servico: string; min: number; max: number; observacao: string | null }[] };

/** Lê a planilha "Base de dados dos fornecedores": uma linha por empresa, uma coluna por serviço. */
export function lerBaseCustos(abas: { nome: string; matriz: unknown[][] }[]): FornecedorBase[] {
  const out: FornecedorBase[] = [];
  for (const aba of abas) {
    const h = aba.matriz.findIndex((l) => semAcento(l?.[0]) === "empresa");
    if (h < 0) continue;
    const cab = aba.matriz[h].map((c) => String(c ?? "").replace(/\s+/g, " ").trim());
    const col = (re: RegExp) => cab.findIndex((c) => re.test(semAcento(c)));
    const ci = col(/^(periodo|dia) inicial/), cf = col(/^(periodo|dia) final/), cv = col(/^vencimento/);
    const tipo = /chip/i.test(aba.nome) ? "chip" as const : "plataforma" as const;
    for (const l of aba.matriz.slice(h + 1)) {
      const nome = String(l?.[0] ?? "").trim();
      if (!nome) continue;
      const tarifas: FornecedorBase["tarifas"] = [];
      cab.forEach((servico, i) => {
        if (i === 0 || !servico || i === ci || i === cf || i === cv) return;
        const f = lerFaixa(l[i]);
        if (f) tarifas.push({ servico, min: f.min, max: f.max, observacao: f.texto });
      });
      out.push({ nome, tipo, ciclo_inicio: ci < 0 ? null : dia(l[ci] ?? null), ciclo_fim: cf < 0 ? null : dia(l[cf] ?? null), dia_vencimento: cv < 0 ? null : dia(l[cv] ?? null), tarifas });
    }
  }
  return out;
}

/** O que muda nos preços ao importar a base de novo: iguais ficam, diferentes fecham a vigência e abrem outra. */
export function planoTarifas(atuais: Tarifa[], base: FornecedorBase["tarifas"]) {
  const abertas = atuais.filter((t) => !t.vigencia_fim);
  const novas: FornecedorBase["tarifas"] = [], alteradas: { antiga: Tarifa; nova: FornecedorBase["tarifas"][number] }[] = [];
  for (const b of base) {
    const t = abertas.find((x) => semAcento(x.servico) === semAcento(b.servico));
    if (!t) novas.push(b);
    else if (Math.abs(Number(t.valor_min) - b.min) > 0.00005 || Math.abs(Number(t.valor_max) - b.max) > 0.00005) alteradas.push({ antiga: t, nova: b });
  }
  return { novas, alteradas };
}

// ------------------------------------------------------------------ medição do fornecedor
export type ItemMedicao = { identificador: string; servico: string | null; valor: number; dias: number | null };
export type MapaColunas = { cabecalho: number; identificador: number; valor: number; servico: number | null; dias: number | null };

const NOMES = {
  identificador: [/^(n[ºo°.]* ?)?(de )?serie/, /^imei/, /^iccid/, /^placa/, /^unidade/, /^equipamento/, /^(linha|numero|msisdn|telefone)/, /^identificador/],
  valor: [/^valorpagarfinal/, /^(valor )?total( cobrado)?$/, /^mensalidade/, /^valor (cobrado|final|liquido|a pagar)/, /^valor/, /^preco/],
  servico: [/^(produto|servico|modulo|plano|pacote)/],
  dias: [/^dias/, /^(qtd|quantidade).*dias/],
};
/** Sugere as colunas da medição; a pessoa confere e pode trocar na tela. */
export function sugerirColunas(matriz: unknown[][]): MapaColunas | null {
  for (let h = 0; h < Math.min(matriz.length, 30); h++) {
    const cab = (matriz[h] ?? []).map(semAcento);
    const achar = (res: RegExp[]) => { for (const re of res) { const i = cab.findIndex((c) => re.test(c)); if (i >= 0) return i; } return -1; };
    const identificador = achar(NOMES.identificador), valor = achar(NOMES.valor);
    if (identificador < 0 || valor < 0 || identificador === valor) continue;
    const s = achar(NOMES.servico), d = achar(NOMES.dias);
    return { cabecalho: h, identificador, valor, servico: s < 0 ? null : s, dias: d < 0 ? null : d };
  }
  return null;
}
export function lerItensMatriz(matriz: unknown[][], m: MapaColunas): { itens: ItemMedicao[]; ignoradas: number } {
  const itens: ItemMedicao[] = [];
  let ignoradas = 0;
  for (const l of matriz.slice(m.cabecalho + 1)) {
    if (!l || l.every((c) => c === null || c === undefined || c === "")) continue;
    const identificador = String(l[m.identificador] ?? "").trim();
    const valor = lerValor(l[m.valor]);
    if (!identificador || !/\d/.test(identificador) && identificador.length < 3 || /^(sub)?total/i.test(identificador) || valor === null) { ignoradas++; continue; }
    const dias = m.dias == null ? null : lerValor(l[m.dias]);
    itens.push({ identificador, valor: r2(valor), servico: m.servico == null ? null : String(l[m.servico] ?? "").trim() || null, dias: dias == null ? null : Math.round(dias) });
  }
  return { itens, ignoradas };
}
/** Texto copiado do PDF: linhas que começam com o número do item e têm valores em R$ (o último é o total). */
export function lerItensTexto(texto: string): { itens: ItemMedicao[]; ignoradas: number } {
  const itens: ItemMedicao[] = [];
  let ignoradas = 0;
  for (const linha of texto.split(/\r?\n/)) {
    const valores = linha.match(/R\$\s*[\d.]*\d(?:,\d+)?/g);
    if (!valores) continue;
    const m = linha.match(/^\s*([A-Za-z0-9-]*\d[A-Za-z0-9-]{3,})\s+(.*?)\s*R\$/);
    if (!m) { ignoradas++; continue; }
    itens.push({ identificador: m[1], servico: m[2].trim() || null, valor: r2(numeros(valores[valores.length - 1])[0]), dias: null });
  }
  return { itens, ignoradas };
}

// ------------------------------------------------------------------ conferência
export type Cadastro = { chave: string; identificadores: string[]; alvo: string | null; status: string | null; cliente: string | null; modelo: string | null };
export type Resultado = "ok" | "duplicado" | "sem_cadastro" | "outra_plataforma" | "nao_ativo" | "acima_tarifa" | "abaixo_tarifa" | "nao_verificado" | "nao_cobrado";
export const RESULTADO_LABEL: Record<Resultado, string> = {
  ok: "Conferido", duplicado: "Repetido na medição", sem_cadastro: "Sem cadastro", outra_plataforma: "Cadastrado em outro fornecedor", nao_ativo: "Não está ativo no cadastro",
  acima_tarifa: "Valor acima do preço", abaixo_tarifa: "Valor abaixo do preço", nao_verificado: "Não verificado", nao_cobrado: "Ativo e não cobrado",
};
export type ItemConferido = ItemMedicao & { resultado: Resultado; motivo: string | null; cadastro: Cadastro | null };

export const normId = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+(?=.)/, "");
export const estaAtivo = (status: string | null, tipo: "plataforma" | "chip") => {
  const s = semAcento(status);
  return tipo === "chip" ? !!s && !/cancel|descart/.test(s) : s.startsWith("vincul");
};

/**
 * Confere cada item cobrado e lista os ativos que não vieram na medição. O cadastro traz todas as situações
 * do período (um item ativo em qualquer dia do ciclo é cobrável).
 */
export function conferirItens(p: { itens: ItemMedicao[]; cadastro: Cadastro[]; parametros: ParametrosAuditoria; tarifas: Tarifa[]; periodo: { de: string; ate: string } }): ItemConferido[] {
  const { itens, cadastro, parametros: a, periodo } = p;
  const tipo = a.tipo === "chip" ? "chip" : "plataforma";
  const alvo = semAcento(a.alvo);
  const comparar = !!alvo && (a.identificador === "serie" || a.identificador === "iccid");
  const doAlvo = (c: Cadastro) => semAcento(c.alvo) === alvo;
  const ativo = (c: Cadastro) => doAlvo(c) && estaAtivo(c.status, tipo);

  const idx = new Map<string, Cadastro[]>();
  if (comparar) for (const c of cadastro) for (const id of new Set(c.identificadores.map(normId))) if (id) idx.set(id, [...(idx.get(id) ?? []), c]);
  const chaves = [...idx.keys()];
  const buscar = (id: string): { linhas: Cadastro[]; parcial: boolean } => {
    const exato = idx.get(id);
    if (exato) return { linhas: exato, parcial: false };
    if (id.length < 7) return { linhas: [], parcial: false };
    // Fornecedor que manda só um pedaço da série: aceita quando aponta para um único item.
    const linhas = chaves.filter((k) => k.includes(id)).flatMap((k) => idx.get(k)!);
    return new Set(linhas.map((c) => c.chave)).size === 1 ? { linhas, parcial: true } : { linhas: [], parcial: false };
  };

  const vig = tarifasVigentes(p.tarifas, periodo.de, periodo.ate);
  const conferirPreco = (i: ItemMedicao): { resultado: Resultado; motivo: string } | null => {
    if (!vig.length) return null;
    const doServico = vig.filter((t) => i.servico && semAcento(t.servico) === semAcento(i.servico));
    const ts = doServico.length ? doServico : vig;
    const min = Math.min(...ts.map((t) => Number(t.valor_min))), max = Math.max(...ts.map((t) => Number(t.valor_max)));
    const faixa = min === max ? brl(min) : `${brl(min)} a ${brl(max)}`;
    // Com vários módulos na mesma linha não dá para saber a soma certa: só compara quando o serviço está na tabela ou há um preço só.
    if (!doServico.length && vig.length > 1) return null;
    if (i.valor > max + 0.011) return { resultado: "acima_tarifa", motivo: `Preço da base: ${faixa}. Veja se a linha inclui chip ou outro serviço` };
    if (i.valor < min - 0.011) {
      const esperado = i.dias != null ? valorProrata(max, i.dias, a.prorata, periodo) : null;
      if (esperado != null && Math.abs(esperado - i.valor) <= 0.02) return null;
      return { resultado: "abaixo_tarifa", motivo: esperado != null ? `Pro-rata de ${i.dias} dia(s) daria ${brl(esperado)}` : `Preço da base: ${faixa}. Pode ser pro-rata: falta a regra ou os dias` };
    }
    return null;
  };

  const vistos = new Set<string>(), cobrados = new Set<string>();
  const out = itens.map((i): ItemConferido => {
    const id = normId(i.identificador);
    const { linhas, parcial } = comparar ? buscar(id) : { linhas: [], parcial: false };
    const c = linhas.find(ativo) ?? linhas.find(doAlvo) ?? linhas[0] ?? null;
    for (const l of linhas) cobrados.add(l.chave);
    const chave = `${c?.chave ?? id}|${semAcento(i.servico)}`;
    const repetido = vistos.has(chave);
    vistos.add(chave);
    const r = (resultado: Resultado, motivo: string | null): ItemConferido => ({ ...i, resultado, motivo, cadastro: c });
    if (repetido) return r("duplicado", "Mesmo item e serviço em mais de uma linha");
    if (comparar) {
      if (!c) return r("sem_cadastro", "Não achado no GSystem");
      if (!doAlvo(c)) return r("outra_plataforma", `No GSystem: ${c.alvo ?? "sem plataforma"}`);
      if (!ativo(c)) return r("nao_ativo", `No GSystem: ${(c.status ?? "sem status").replace(/_/g, " ")}`);
    }
    const preco = conferirPreco(i);
    if (preco) return r(preco.resultado, preco.motivo);
    if (!comparar) return r("nao_verificado", a.identificador === "placa" ? "Medição por placa ainda não é comparada com o cadastro" : "Falta informar o nome no GSystem e o identificador");
    return r("ok", parcial ? "Achado por parte da série" : null);
  });
  if (comparar) {
    const faltou = new Set<string>();
    for (const c of cadastro) if (ativo(c) && !cobrados.has(c.chave) && !faltou.has(c.chave)) {
      faltou.add(c.chave);
      out.push({ identificador: c.identificadores[0] ?? c.chave, servico: null, valor: 0, dias: null, resultado: "nao_cobrado", motivo: "Ativo no período e fora da medição", cadastro: c });
    }
  }
  return out;
}
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export type ResumoConferencia = { cobrados: number; valor_itens: number; conferido: number; a_conferir: number; valor_a_conferir: number; nao_cobrados: number; por_resultado: Partial<Record<Resultado, { qtd: number; valor: number }>>; diferenca_nota: number | null };
/** Cobrança a conferir e item não cobrado ficam separados: o segundo não é economia. */
export function resumirConferencia(itens: ItemConferido[], valorNota: number | null): ResumoConferencia {
  const por: ResumoConferencia["por_resultado"] = {};
  for (const i of itens) { const x = (por[i.resultado] ??= { qtd: 0, valor: 0 }); x.qtd++; x.valor = r2(x.valor + i.valor); }
  const cob = itens.filter((i) => i.resultado !== "nao_cobrado");
  const ruins = cob.filter((i) => i.resultado !== "ok" && i.resultado !== "nao_verificado");
  const soma = (l: ItemConferido[]) => r2(l.reduce((s, i) => s + i.valor, 0));
  const valor_itens = soma(cob);
  return { cobrados: cob.length, valor_itens, conferido: por.ok?.qtd ?? 0, a_conferir: ruins.length, valor_a_conferir: soma(ruins), nao_cobrados: por.nao_cobrado?.qtd ?? 0, por_resultado: por, diferenca_nota: valorNota == null ? null : r2(valorNota - valor_itens) };
}

// ------------------------------------------------------------------ conclusões
export type CobrancaLida = { id: string; valor: number; /** Valor integral da NF, antes dos impostos retidos. */ valor_bruto?: number | null; vencimento: string; origem: string | null; descricao: string | null; documento: string | null };
export type Conclusao = {
  chave: string; situacao: "divergencia" | "ok" | "sem_conclusao"; titulo: string; evidencia: string;
  cobrado: number | null; ativos: number | null; diferenca: number | null; valor: number | null; referencia: string | null;
};
export const SITUACAO_LABEL: Record<Conclusao["situacao"], string> = { divergencia: "Divergência", ok: "Confere", sem_conclusao: "Sem conclusão" };

/** Cobrança mensal mais recente: CNPJ do fornecedor (mesma raiz) e vencimento perto do dia combinado; nota recebida vale mais que previsão. */
export function cobrancaMensal(f: FornecedorAuditado, lancs: CobrancaLida[]): CobrancaLida | null {
  const doc = String(f.documento ?? "").replace(/\D/g, "");
  if (doc.length !== 14 || !f.dia_vencimento) return null;
  const perto = (d: string) => { const x = Math.abs(Number(d.slice(8, 10)) - f.dia_vencimento!); return Math.min(x, 30 - x) <= 4; };
  const l = lancs.filter((x) => String(x.documento ?? "").replace(/\D/g, "").slice(0, 8) === doc.slice(0, 8) && x.vencimento && perto(x.vencimento));
  if (!l.length) return null;
  const mes = l.map((x) => x.vencimento.slice(0, 7)).sort().at(-1)!;
  const peso = (x: CobrancaLida) => (x.valor_bruto ? 2 : x.origem === "bomcontrole" ? 0 : 1);
  return l.filter((x) => x.vencimento.startsWith(mes)).sort((a, b) => peso(b) - peso(a) || Number(b.valor) - Number(a.valor))[0];
}

const dataBR = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const qtd = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const TITULO: Partial<Record<Resultado, string>> = {
  duplicado: "repetido(s) na medição", sem_cadastro: "sem cadastro no GSystem", outra_plataforma: "cadastrado(s) em outro fornecedor",
  nao_ativo: "não ativo(s) no cadastro", acima_tarifa: "com valor acima do preço", abaixo_tarifa: "com valor abaixo do preço",
};

/** O que dá para concluir hoje sobre o fornecedor. Sempre devolve ao menos uma linha: divergência, confere, ou o que falta para concluir. */
export function conclusoesDoFornecedor(p: {
  f: FornecedorAuditado; tarifas: Tarifa[]; medicao: { id: string; competencia: string; resumo: ResumoConferencia; base_cadastro: string } | null; cobranca: CobrancaLida | null; ativos: number | null; hoje: string;
}): Conclusao[] {
  const { f, medicao: m, cobranca: c } = p;
  const vazio = { cobrado: null, ativos: null, diferenca: null, valor: null };
  const out: Conclusao[] = [];
  if (m) {
    const mes = m.competencia.slice(0, 7).split("-").reverse().join("/");
    const base = `Medição de ${mes}: ${m.resumo.cobrados} itens, ${brl(m.resumo.valor_itens)}.${m.base_cadastro === "atual" ? " Comparada com o cadastro do dia da conferência." : ""}`;
    for (const [r, t] of Object.entries(TITULO) as [Resultado, string][]) {
      const x = m.resumo.por_resultado[r];
      if (x) out.push({ ...vazio, chave: `medicao:${m.competencia.slice(0, 7)}:${r}`, situacao: "divergencia", titulo: `${x.qtd} item(ns) ${t}`, evidencia: base, diferenca: x.qtd, valor: x.valor, referencia: m.competencia });
    }
    if (m.resumo.diferenca_nota && Math.abs(m.resumo.diferenca_nota) > 0.01) out.push({ ...vazio, chave: `medicao:${m.competencia.slice(0, 7)}:nota`, situacao: "divergencia", titulo: "A nota não bate com a soma dos itens", evidencia: base, valor: m.resumo.diferenca_nota, referencia: m.competencia });
    if (!out.length) out.push(m.resumo.por_resultado.nao_verificado
      ? { ...vazio, chave: `medicao:${m.competencia.slice(0, 7)}:nv`, situacao: "sem_conclusao", titulo: "Itens não comparados com o cadastro", evidencia: base, referencia: m.competencia }
      : { ...vazio, chave: `medicao:${m.competencia.slice(0, 7)}:ok`, situacao: "ok", titulo: "Todos os itens cobrados conferem", evidencia: base, cobrado: m.resumo.cobrados, referencia: m.competencia });
  }
  // Por quantidade: só com um preço único em vigor. Com vários preços, o valor não diz quantos itens foram cobrados.
  const vig = tarifasVigentes(p.tarifas, p.hoje, p.hoje);
  const preco = vig.length === 1 && Number(vig[0].valor_min) === Number(vig[0].valor_max) ? Number(vig[0].valor_min) : null;
  if (c && preco && p.ativos != null) {
    // Sempre pelo valor integral da NF: o boleto vem sem os impostos retidos e daria quantidade menor que a cobrada.
    const base = Number(c.valor_bruto) || Number(c.valor);
    const n = Math.round((base / preco) * 10) / 10;
    const dif = Math.round((n - p.ativos) * 10) / 10;
    const retido = c.valor_bruto ? r2(Number(c.valor_bruto) - Number(c.valor)) : 0;
    const fonte = c.valor_bruto ? `valor integral da NF${retido > 0.01 && c.origem !== "bomcontrole" ? `; no boleto, ${brl(Number(c.valor))} sem os impostos retidos` : ""}`
      : `ATENÇÃO: valor ${c.origem === "bomcontrole" ? "do Bom Controle, pode ser previsão" : "do boleto"}; falta informar o valor integral da NF`;
    out.push({
      chave: `quantidade:${c.vencimento.slice(0, 7)}`, referencia: c.vencimento, cobrado: n, ativos: p.ativos, diferenca: dif, valor: r2(dif * preco),
      situacao: Math.abs(dif) < 1 ? "ok" : "divergencia",
      titulo: Math.abs(dif) < 1 ? "Quantidade cobrada confere com o cadastro" : dif > 0 ? `Cobrou ${qtd(dif)} a mais que os ativos no cadastro` : `Cobrou ${qtd(-dif)} a menos que os ativos no cadastro`,
      evidencia: `${brl(base)} ÷ ${brl(preco)} = ${qtd(n)} mensalidades cheias (${fonte}; vencimento ${dataBR(c.vencimento)}). ${p.ativos} ativos em "${f.auditoria.alvo}" no GSystem em ${dataBR(p.hoje)}.`,
    });
  }
  if (!out.length) {
    const falta = !f.documento ? "Falta o CNPJ, para achar a cobrança." : !vig.length ? "Falta o preço em vigor." : !c ? "Nenhuma cobrança mensal achada com este CNPJ perto do dia de vencimento."
      : !preco ? "Tem mais de um preço: só dá para concluir com a medição item a item." : "Falta o nome no GSystem, para contar os ativos.";
    out.push({ ...vazio, chave: "pendente", situacao: "sem_conclusao", titulo: "Ainda não dá para concluir", evidencia: falta, referencia: c?.vencimento ?? null });
  }
  return out;
}
