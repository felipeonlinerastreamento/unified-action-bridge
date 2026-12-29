/**
 * Cobranças repetidas e documentos que não são conta da empresa (regras puras, sem acesso ao banco).
 * A mesma nota costuma chegar em vários e-mails (boleto, resposta com a imagem da nota, lembrete) e ainda
 * existir como previsão no Bom Controle: aqui se decide o que é a mesma conta e qual lançamento fica.
 */
import { soDigitos } from "@/lib/finance-fornecedores";

export type Cobranca = {
  id: string; tipo?: string; status: string; origem: string; valor: number | string;
  vencimento: string | null; data_emissao?: string | null; created_at?: string | null;
  documento_contraparte: string | null; contraparte: string | null;
  numero_documento: string | null; linha_digitavel: string | null;
  aprovacao?: string | null; arquivo_nome?: string | null;
};
export type Certeza = "certa" | "provavel";
export type Igualdade = { certeza: Certeza; motivo: string; alerta?: string };
export type GrupoCobranca<T extends Cobranca = Cobranca> = { chave: string; principal: T; copias: { lanc: T; certeza: Certeza; motivo: string }[]; alerta: string | null };

const TOL_PREVISAO = 0.25;
const val = (c: { valor: number | string }) => Number(c.valor) || 0;
const semAcento = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const dias = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000;
const raiz = (doc: string | null | undefined) => { const d = soDigitos(doc); return d.length === 14 ? d.slice(0, 8) : d.length === 11 ? d : ""; };
const numero = (n: string | null | undefined) => { const d = soDigitos(n).replace(/^0+/, ""); return d.length >= 2 ? d : ""; };
const linha = (l: string | null | undefined) => { const d = soDigitos(l); return d.length >= 44 ? d : ""; };

/** CNPJ com dígitos verificadores corretos (a leitura por IA às vezes troca um dígito). */
export function cnpjValido(doc: string | null | undefined): boolean {
  const d = soDigitos(doc);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const dv = (n: number) => {
    let soma = 0, peso = n - 7;
    for (let i = 0; i < n; i++) { soma += Number(d[i]) * peso--; if (peso < 2) peso = 9; }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

function mesmoFornecedor(a: Cobranca, b: Cobranca): boolean {
  const ra = raiz(a.documento_contraparte), rb = raiz(b.documento_contraparte);
  if (ra && rb) return ra === rb;
  const na = semAcento(a.contraparte);
  return !!na && na === semAcento(b.contraparte);
}

/** Diz se dois lançamentos a pagar são a mesma conta. Previsão do Bom Controle nunca é "certa": o valor é estimado. */
export function mesmaCobranca(a: Cobranca, b: Cobranca): Igualdade | null {
  if (a.id === b.id || val(a) <= 0 || val(b) <= 0) return null;
  const bcA = a.origem === "bomcontrole", bcB = b.origem === "bomcontrole";
  if (bcA && bcB) return null;
  const la = linha(a.linha_digitavel), lb = linha(b.linha_digitavel);
  if (la && la === lb) return { certeza: "certa", motivo: "mesmo boleto (linha digitável igual)" };
  if (!mesmoFornecedor(a, b)) return null;
  const d = a.vencimento && b.vencimento ? dias(a.vencimento, b.vencimento) : null;
  const igual = Math.abs(val(a) - val(b)) < 0.01;

  if (bcA || bcB) {
    if (d == null || d > 6) return null;
    if (igual) return { certeza: "provavel", motivo: "previsão do Bom Controle com o mesmo valor" };
    return Math.abs(val(a) - val(b)) <= TOL_PREVISAO * Math.max(val(a), val(b))
      ? { certeza: "provavel", motivo: "previsão do Bom Controle com valor estimado" } : null;
  }

  if (!igual) return null;
  const na = numero(a.numero_documento), nb = numero(b.numero_documento);
  const boletosDiferentes = !!la && !!lb;
  if (na && na === nb && (d == null || d <= 5)) {
    return boletosDiferentes
      ? { certeza: "provavel", motivo: "mesma nota e mesmo valor, mas com boletos diferentes", alerta: "Mesma nota com dois boletos diferentes: confirme com o fornecedor, por um contato que você já tem, qual é o verdadeiro antes de pagar." }
      : { certeza: "certa", motivo: `mesmo fornecedor, documento ${na} e valor` };
  }
  if (d != null && d <= 3 && !boletosDiferentes && (!na || !nb || !!la !== !!lb)) return { certeza: "provavel", motivo: "mesmo fornecedor, valor e vencimento" };
  return null;
}

/** Ordem de quem fica: pago, aprovado, com boleto, com PDF, o que não é previsão e, por fim, o mais antigo. */
export function escolherPrincipal<T extends Cobranca>(lista: T[]): T {
  const peso = (c: T) => (c.status === "pago" ? 32 : 0) + (c.origem === "bomcontrole" ? 0 : 16) + (c.aprovacao === "aprovado" ? 8 : 0) + (linha(c.linha_digitavel) ? 4 : 0) + (/\.pdf$/i.test(c.arquivo_nome ?? "") ? 2 : 0);
  return [...lista].sort((a, b) => peso(b) - peso(a) || String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || a.id.localeCompare(b.id))[0];
}

export const parDistinto = (a: string, b: string) => [a, b].sort().join("|");

/** Notas sem boleto que, somadas, dão exatamente o valor de um boleto do mesmo fornecedor. */
function notasQueSomam<T extends Cobranca>(boleto: T, notas: T[]): T[] {
  const cand = notas.slice(0, 8), alvo = Math.round(val(boleto) * 100);
  for (let m = (1 << cand.length) - 1; m > 0; m--) {
    const sel = cand.filter((_, i) => m & (1 << i));
    if (sel.length >= 2 && sel.reduce((s, c) => s + Math.round(val(c) * 100), 0) === alvo) return sel;
  }
  return [];
}

/** Agrupa os lançamentos a pagar que são a mesma conta. `distintas` = pares que alguém já disse que são contas diferentes. */
export function gruposDuplicados<T extends Cobranca>(lancs: T[], distintas: Set<string> = new Set()): GrupoCobranca<T>[] {
  const ativos = lancs.filter((l) => (l.tipo ?? "pagar") === "pagar" && l.status !== "cancelado" && val(l) > 0);
  const reais = ativos.filter((l) => l.origem !== "bomcontrole");
  const previsoes = ativos.filter((l) => l.origem === "bomcontrole");
  const separadas = (a: T, b: T) => distintas.has(parDistinto(a.id, b.id));

  const pai = new Map<string, string>(reais.map((r) => [r.id, r.id]));
  const achar = (x: string): string => { while (pai.get(x) !== x) x = pai.get(x)!; return x; };
  for (let i = 0; i < reais.length; i++) for (let j = i + 1; j < reais.length; j++) {
    if (reais[i].status === "pago" && reais[j].status === "pago") continue;
    if (!separadas(reais[i], reais[j]) && mesmaCobranca(reais[i], reais[j])) pai.set(achar(reais[j].id), achar(reais[i].id));
  }
  const grupos = new Map<string, T[]>();
  for (const r of reais) grupos.set(achar(r.id), [...(grupos.get(achar(r.id)) ?? []), r]);

  // Notas que somam o boleto (ex.: nota de serviço + nota de SMS num boleto só).
  const somadas = new Map<string, string>();
  for (const b of reais.filter((r) => linha(r.linha_digitavel))) {
    const base = b.data_emissao ?? b.created_at;
    const notas = reais.filter((n) => n.id !== b.id && n.status === "aberto" && !linha(n.linha_digitavel) && !somadas.has(n.id) && (grupos.get(achar(n.id))?.length ?? 1) === 1
      && mesmoFornecedor(n, b) && !separadas(n, b) && !!base && !!(n.data_emissao ?? n.created_at) && dias(base, (n.data_emissao ?? n.created_at)!) <= 15);
    for (const n of notasQueSomam(b, notas)) { somadas.set(n.id, b.id); grupos.delete(achar(n.id)); grupos.get(achar(b.id))!.push(n); }
  }

  // Cada previsão do Bom Controle entra em um grupo só, e cada grupo recebe no máximo uma (a mais próxima).
  const pares: { g: string; p: T; dist: number }[] = [];
  for (const [g, itens] of grupos) for (const p of previsoes) {
    const cand = itens.filter((i) => !somadas.has(i.id) && !(p.status === "pago" && i.status === "pago") && !separadas(i, p) && mesmaCobranca(i, p));
    if (cand.length) pares.push({ g, p, dist: Math.min(...cand.map((i) => Math.abs(val(i) - val(p)) + dias(i.vencimento!, p.vencimento!) / 100)) });
  }
  const gUsado = new Set<string>(), pUsado = new Set<string>();
  for (const x of pares.sort((a, b) => a.dist - b.dist)) {
    if (gUsado.has(x.g) || pUsado.has(x.p.id)) continue;
    gUsado.add(x.g); pUsado.add(x.p.id); grupos.get(x.g)!.push(x.p);
  }

  const out: GrupoCobranca<T>[] = [];
  for (const itens of grupos.values()) {
    if (itens.length < 2) continue;
    const principal = escolherPrincipal(itens.filter((i) => !somadas.has(i.id)));
    // Conta paga nunca vira cópia: o pagamento existe e precisa continuar aparecendo.
    const outros = itens.filter((i) => i.id !== principal.id && i.status === "aberto");
    if (!outros.length) continue;
    let alerta: string | null = null;
    const copias = outros.map((l) => {
      if (somadas.has(l.id)) return { lanc: l, certeza: "provavel" as Certeza, motivo: "nota que faz parte do valor do boleto" };
      const ig = itens.filter((i) => i.id !== l.id).map((i) => mesmaCobranca(l, i)).filter(Boolean) as Igualdade[];
      alerta ??= ig.find((i) => i.alerta)?.alerta ?? null;
      const direta = mesmaCobranca(l, principal) ?? ig[0];
      return { lanc: l, certeza: direta?.certeza ?? "provavel", motivo: direta?.motivo ?? "mesma conta" };
    });
    out.push({ chave: itens.map((i) => i.id).sort().join("|"), principal, copias, alerta });
  }
  return out.sort((a, b) => String(a.principal.vencimento ?? "9").localeCompare(String(b.principal.vencimento ?? "9")));
}

/** O que a cópia tem e falta no lançamento que fica (boleto, vencimento, anexo em PDF, categoria…). */
export function completarPrincipal(principal: Record<string, any>, copias: Record<string, any>[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const reais = copias.filter((c) => c.origem !== "bomcontrole" && Math.abs(val(c as Cobranca) - val(principal as Cobranca)) < 0.01);
  const falta = (k: string) => principal[k] == null || principal[k] === "";
  for (const k of ["vencimento", "data_emissao", "valor_bruto", "numero_documento", "documento_contraparte", "linha_digitavel"]) {
    if (falta(k)) { const c = reais.find((x) => x[k] != null && x[k] !== ""); if (c) out[k] = c[k]; }
  }
  if (out.linha_digitavel) out.tipo_documento = "boleto";
  for (const k of ["fornecedor_id", "categoria_id", "conta_bancaria_id", "empresa_id"]) {
    if (falta(k)) { const c = copias.find((x) => x[k] != null); if (c) out[k] = c[k]; }
  }
  if (!/\.pdf$/i.test(principal.arquivo_nome ?? "")) {
    const c = reais.find((x) => x.arquivo_path && /\.pdf$/i.test(x.arquivo_nome ?? ""));
    if (c) { out.arquivo_path = c.arquivo_path; out.arquivo_nome = c.arquivo_nome; }
  }
  return out;
}

// ------------------------------------------------------------------ o documento é conta nossa?
export type TipoSeparado = "duplicado" | "nao_pertence" | "nao_cobranca" | "suspeito" | "fora_bc";
export const SEPARADO_LABEL: Record<TipoSeparado, string> = { duplicado: "Repetida", nao_pertence: "Não é da empresa", nao_cobranca: "Não é cobrança", suspeito: "Suspeita de golpe", fora_bc: "Saiu do Bom Controle" };
export type Triagem = { acao: "lancar" } | { acao: "ignorar"; motivo: string } | { acao: "separar"; tipo: TipoSeparado; motivo: string };

export function triarDocumento(x: {
  natureza: string | null; emitente: string | null; pagador: string | null; pagadorNome?: string | null;
  valor: number; tipoDocumento: string | null; soImagem: boolean; lido: boolean; temXml: boolean; nossosCnpj: Iterable<string>;
}): Triagem {
  const nossas = new Set([...x.nossosCnpj].map((c) => soDigitos(c).slice(0, 8)).filter((c) => c.length === 8));
  const emitente = soDigitos(x.emitente), pagador = soDigitos(x.pagador);
  if (emitente.length === 14 && nossas.has(emitente.slice(0, 8))) return { acao: "separar", tipo: "nao_pertence", motivo: "Documento em que nós é que recebemos (fatura, medição ou ordem de compra de cliente)." };
  if (nossas.size && cnpjValido(pagador) && !nossas.has(pagador.slice(0, 8)) && pagador !== emitente) {
    return { acao: "separar", tipo: "nao_pertence", motivo: `Cobrança em nome de outra empresa: ${x.pagadorNome ? `${x.pagadorNome}, ` : ""}CNPJ ${pagador}.` };
  }
  if (x.temXml) return { acao: "lancar" };
  if (x.valor <= 0) {
    if (x.soImagem) return { acao: "ignorar", motivo: "só imagem no e-mail (assinatura ou banner), sem dados de cobrança" };
    if (x.lido && (x.natureza === "informativo" || x.tipoDocumento === "outro")) return { acao: "ignorar", motivo: "documento sem cobrança (comunicado ou informativo)" };
    return { acao: "lancar" };
  }
  if (x.natureza === "receber") return { acao: "separar", tipo: "nao_pertence", motivo: "Documento de cliente (medição, ordem de compra ou fatura nossa): é conta a receber." };
  if (x.natureza === "informativo") return { acao: "separar", tipo: "nao_cobranca", motivo: "Documento informativo, sem cobrança a pagar (ex.: recibo de declaração ou comunicado)." };
  return { acao: "lancar" };
}

/** Guia de imposto verdadeira é documento de arrecadação: a linha digitável começa com 8. Boleto bancário no lugar é sinal de golpe. */
export function guiaSuspeita(c: { contraparte: string | null; descricao: string | null; linha_digitavel: string | null }): string | null {
  const l = linha(c.linha_digitavel);
  if (!l || l.startsWith("8")) return null;
  const texto = `${c.contraparte ?? ""} ${c.descricao ?? ""}`;
  if (!/receita federal|minist[eé]rio da fazenda|sefaz|secretaria d[ae] (estado d[ae] )?fazenda/i.test(texto) && !/^\s*(DAS|DARF|GPS|Simples Nacional)\b/.test(c.descricao ?? "")) return null;
  return "Guia de imposto com linha digitável de boleto bancário (guia verdadeira começa com 8). Não pague: gere a guia no site oficial ou confirme com a contabilidade.";
}
