/**
 * Regras puras do gestor de Contratos (testadas em contratos.test.ts):
 * campos dos modelos, qualificação do contratante, montagem do texto, vigência/situação,
 * máscara de dados e trilha de auditoria.
 */

export type StatusContrato = "rascunho" | "enviado" | "assinado" | "cancelado" | "nao_assinado" | "aceito_tacito"; // nao_assinado: trazido do GSystem sem sinal de assinatura; aceito_tacito: termo de ciência sem resposta no prazo
export type SituacaoContrato = StatusContrato | "vigente" | "vencendo" | "encerrado";

export type Veiculo = { placa: string; chassi?: string; renavam?: string; marca?: string; modelo?: string; ano?: string };

/** Dados preenchidos no editor (ficam em contratos.dados). */
export type DadosContrato = {
  tipo_pessoa: "PJ" | "PF";
  cliente_nome: string;
  cliente_documento: string;
  endereco: string;
  representante_nome?: string;
  representante_rg?: string;
  representante_cpf?: string;
  estado_civil?: string;
  profissao?: string;
  rg?: string;
  planos: string[];          // simples, porta, monitriip, frotas, video
  instalacao: "credenciado" | "cliente";
  vigencia_meses: number;
  vigencia_inicio: string;   // AAAA-MM-DD
  remuneracao?: string;
  veiculos: Veiculo[];
  equipamentos?: string;
  kit_instalacao?: string;
  valor_implantacao?: string;
  valor_mensalidade?: string;
  valor_visita_frustrada?: string;
  valor_telemetria?: string;
  valor_identificador?: string;
  valor_modulo_camera?: string;
  valor_camera_motorista?: string;
  valor_cracha?: string;
  email_cobranca?: string;
  local?: string;
  data_documento?: string;   // AAAA-MM-DD
  /** Modelo do documento: contrato de licenciamento (padrão) ou termo de ciência. */
  modelo?: "licenciamento" | "termo_ciencia";
  /** Termo de ciência: contrato do cliente enviado antes, citado no texto. */
  contrato_referencia?: { id: string; numero: number; enviado_em: string | null } | null;
};

export const PLANOS = [
  { key: "simples", label: "Rastreamento Simples" },
  { key: "porta", label: "Simples com Alerta de Porta Aberta" },
  { key: "monitriip", label: "Rastreamento com Monitriip" },
  { key: "frotas", label: "Rastreamento de Frotas" },
  { key: "video", label: "Rastreamento com Vídeo Monitoramento" },
] as const;

export const STATUS_LABEL: Record<SituacaoContrato, string> = {
  rascunho: "Rascunho", enviado: "Aguardando assinatura", assinado: "Assinado", cancelado: "Cancelado", nao_assinado: "Sem assinatura",
  aceito_tacito: "Aceito tacitamente",
  vigente: "Vigente", vencendo: "Vencendo", encerrado: "Encerrado",
};

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const NUMEROS = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze",
  "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove", "vinte"];

export const soDigitos = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");

export function formatarDoc(doc: string): string {
  const d = soDigitos(doc);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return doc;
}

/** CPF mascarado para a trilha pública: ***.456.789-** */
export function mascararCpf(cpf: string): string {
  const d = soDigitos(cpf);
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : "***";
}

/** Telefone/e-mail mascarados para dizer onde o código foi enviado. */
export function mascararDestino(destino: string): string {
  if (destino.includes("@")) {
    const [u, dom] = destino.split("@");
    return `${u.slice(0, 2)}***@${dom}`;
  }
  const d = soDigitos(destino);
  return d.length >= 4 ? `(**) *****-${d.slice(-4)}` : "***";
}

export function dataExtenso(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} de ${MESES[m - 1]} de ${y}`;
}

export function mesesExtenso(n: number): string {
  return `${String(n).padStart(2, "0")} (${n <= 20 ? NUMEROS[n] : String(n)}) meses`;
}

/** Qualificação do contratante: PJ com representante; PF com estado civil, profissão, RG e CPF. */
export function qualificacao(d: DadosContrato): string {
  const doc = formatarDoc(d.cliente_documento);
  if (d.tipo_pessoa === "PF") {
    const partes = [d.cliente_nome, d.estado_civil, d.profissao, d.rg ? `RG nº ${d.rg}` : "", `inscrito(a) no CPF sob nº ${doc}`, `residente à ${d.endereco}`];
    return partes.filter((p) => p && p.trim()).join(", ");
  }
  const rep = d.representante_nome
    ? `, representada por ${d.representante_nome}${d.representante_rg ? `, RG nº ${d.representante_rg}` : ""}${d.representante_cpf ? `, inscrito(a) no CPF sob nº ${formatarDoc(d.representante_cpf)}` : ""}`
    : "";
  return `${d.cliente_nome}, inscrita no CNPJ sob nº ${doc}, situada à ${d.endereco}${rep}`;
}

export function textoVeiculos(vs: Veiculo[]): string {
  if (!vs.length) return "Conforme relação de veículos a ser instalada.";
  return vs.map((v, i) => {
    const campos = [
      `Placa ${v.placa.toUpperCase()}`,
      v.chassi ? `Chassi ${v.chassi}` : "",
      v.renavam ? `Renavam ${v.renavam}` : "",
      [v.marca, v.modelo].filter(Boolean).join(" "),
      v.ano ? `Ano ${v.ano}` : "",
    ].filter(Boolean);
    return `${i + 1}. ${campos.join(" — ")}`;
  }).join("\n");
}

// ------------------------------------------------------------------ termo de ciência (22/12/2026)
/** Termo de Ciência das Condições Contratuais: cita o contrato enviado antes; 5 dias corridos sem resposta = aceito tacitamente. */
export const MODELO_CIENCIA = "termo_ciencia" as const;
export const NOME_TERMO_CIENCIA = "Termo de Ciência das Condições Contratuais";
export const PRAZO_CIENCIA_DIAS = 5;

export function ehTermoCiencia(c: { dados?: unknown } | null | undefined): boolean {
  return (c?.dados as DadosContrato | undefined)?.modelo === MODELO_CIENCIA;
}

/** "o Contrato nº 12, encaminhado em 10/11/2026" (ou o texto genérico, sem contrato escolhido). */
export function textoContratoReferencia(ref: DadosContrato["contrato_referencia"]): string {
  if (!ref?.numero) return "o instrumento contratual";
  const quando = ref.enviado_em ? `, encaminhado em ${ref.enviado_em.slice(0, 10).split("-").reverse().join("/")}` : "";
  return `o Contrato nº ${ref.numero}${quando}`;
}

/** Contrato a citar: o mais recente do cliente já enviado (não rascunho/cancelado nem outro termo). */
export function contratoParaReferencia<T extends { id: string; numero: number; status: string; enviado_em: string | null; created_at?: string | null; cliente_documento: string; tipo_documento?: string | null }>(lista: T[], documento: string): T | null {
  const doc = soDigitos(documento);
  if (doc.length < 11) return null;
  const cand = lista.filter((c) => soDigitos(c.cliente_documento) === doc && tipoDoDocumento(c) === "contrato" && !["rascunho", "cancelado"].includes(c.status));
  cand.sort((a, b) => String(b.enviado_em ?? b.created_at ?? "").localeCompare(String(a.enviado_em ?? a.created_at ?? "")) || b.numero - a.numero);
  return cand[0] ?? null;
}

/** Quem abre o link: o CPF do signatário; sem CPF salvo, o CPF/CNPJ do cliente. */
export function conferirIdentificacao(c: { signatario_cpf?: string | null; cliente_documento?: string | null }, informado: string): boolean {
  const v = soDigitos(informado);
  if (!v) return false;
  const cpf = soDigitos(c.signatario_cpf);
  if (cpf) return v === cpf;
  const doc = soDigitos(c.cliente_documento);
  return doc.length >= 11 && v === doc;
}

/** Termo de ciência enviado há 5 dias corridos ou mais, ainda sem assinatura: vira "Aceito tacitamente". */
export function tacitoVencido(c: { status: string; enviado_em: string | null; dados?: unknown }, agoraIso: string, prazoDias = PRAZO_CIENCIA_DIAS): boolean {
  if (!ehTermoCiencia(c) || c.status !== "enviado" || !c.enviado_em) return false;
  return Date.parse(agoraIso) - Date.parse(c.enviado_em) >= prazoDias * 86_400_000;
}

/** Documento do termo de ciência (uma seção só, sem Anexo I). */
export function montarTermoCiencia(modelo: string, d: DadosContrato, extras: { assinaturas?: string } = {}) {
  const vars = variaveisDe(d, extras);
  const texto = preencher(modelo, vars);
  return { html: `<section class="contrato">${textoParaHtml(texto)}</section>`, faltando: camposFaltando(modelo, vars) };
}

/** Valores de cada campo {{...}} dos modelos a partir dos dados. */
export function variaveisDe(d: DadosContrato, extras: { assinaturas?: string } = {}): Record<string, string> {
  const x = (cond: boolean) => (cond ? "(X)" : "( )");
  const hoje = d.data_documento || d.vigencia_inicio;
  return {
    cliente_qualificacao: qualificacao(d),
    cliente_nome: d.cliente_nome ?? "",
    cliente_documento: d.cliente_documento ? formatarDoc(d.cliente_documento) : "",
    contrato_referencia: textoContratoReferencia(d.contrato_referencia),
    "x:plano_simples": x(d.planos.includes("simples")),
    "x:plano_porta": x(d.planos.includes("porta")),
    "x:plano_monitriip": x(d.planos.includes("monitriip")),
    "x:plano_frotas": x(d.planos.includes("frotas")),
    "x:plano_video": x(d.planos.includes("video")),
    "x:instalacao_credenciado": x(d.instalacao === "credenciado"),
    "x:instalacao_cliente": x(d.instalacao === "cliente"),
    vigencia_texto: mesesExtenso(d.vigencia_meses || 12),
    vigencia_inicio_extenso: d.vigencia_inicio ? dataExtenso(d.vigencia_inicio) : "",
    remuneracao: d.remuneracao?.trim() || remuneracaoPadrao(d),
    veiculos: textoVeiculos(d.veiculos || []),
    equipamentos: d.equipamentos ?? "",
    kit_instalacao: d.kit_instalacao ?? "",
    valor_implantacao: d.valor_implantacao ?? "",
    valor_mensalidade: d.valor_mensalidade ?? "",
    valor_visita_frustrada: d.valor_visita_frustrada ?? "",
    valor_telemetria: d.valor_telemetria ?? "",
    valor_identificador: d.valor_identificador ?? "",
    valor_modulo_camera: d.valor_modulo_camera ?? "",
    valor_camera_motorista: d.valor_camera_motorista ?? "",
    valor_cracha: d.valor_cracha ?? "",
    email_cobranca: d.email_cobranca ?? "",
    local: d.local || "São José da Lapa, MG",
    data_extenso: hoje ? dataExtenso(hoje) : "",
    assinaturas: extras.assinaturas ?? "Assinado eletronicamente pelas partes, conforme página de registro de assinaturas.",
  };
}

export function remuneracaoPadrao(d: DadosContrato): string {
  const partes = [];
  if (d.valor_implantacao) partes.push(`Implantação de R$ ${d.valor_implantacao}`);
  if (d.valor_mensalidade) partes.push(`mensalidade de R$ ${d.valor_mensalidade}`);
  return partes.length ? `${partes.join("; ")}, conforme Termo de Adesão (Anexo I).` : "Conforme Termo de Adesão (Anexo I).";
}

/** Troca {{campo}} pelo valor; campo vazio vira linha em branco para não sumir do texto. */
export function preencher(modelo: string, vars: Record<string, string>): string {
  return modelo.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, k: string) => {
    const v = vars[k];
    return v != null && String(v).trim() !== "" ? String(v) : "__________";
  });
}

/** Campos do modelo que ficaram sem valor (para avisar antes de enviar). */
export function camposFaltando(modelo: string, vars: Record<string, string>): string[] {
  const out = new Set<string>();
  for (const m of modelo.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) {
    const v = vars[m[1]];
    if (v == null || String(v).trim() === "") out.add(m[1]);
  }
  return [...out];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Texto preenchido → HTML simples. Linha curta toda em maiúsculas vira título. */
export function textoParaHtml(texto: string): string {
  return texto.split(/\n{2,}/).map((bloco) => {
    const t = bloco.trim();
    if (!t) return "";
    const semNum = t.replace(/[\d.\-–—()IVX ]/g, "");
    const titulo = t.length <= 90 && !t.includes("\n") && semNum.length > 3 && semNum === semNum.toUpperCase() && /[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(semNum);
    const html = esc(t).replace(/\n/g, "<br/>");
    return titulo ? `<h3>${html}</h3>` : `<p>${html}</p>`;
  }).filter(Boolean).join("\n");
}

/** Documento final: contrato + Anexo I (Termo de Adesão). */
export function montarDocumento(modeloContrato: string, modeloTermo: string, d: DadosContrato, extras: { assinaturas?: string } = {}) {
  const vars = variaveisDe(d, extras);
  const contrato = preencher(modeloContrato, vars);
  const termo = preencher(modeloTermo, vars);
  const html = `<section class="contrato">${textoParaHtml(contrato)}</section>\n<section class="anexo"><h2>ANEXO I</h2>\n${textoParaHtml(termo)}</section>`;
  const faltando = [...new Set([...camposFaltando(modeloContrato, vars), ...camposFaltando(modeloTermo, vars)])];
  return { html, faltando };
}

export function somaMeses(iso: string, meses: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const total = y * 12 + (m - 1) + meses;
  const ny = Math.floor(total / 12), nm = total % 12;
  const ultimo = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

/** Fim do período atual. Com renovação automática, avança de período em período até passar de hoje. */
export function fimVigencia(inicio: string, meses: number, renovacao: boolean, hoje: string): string {
  let fim = somaMeses(inicio, meses);
  if (!renovacao) return fim;
  let guarda = 0;
  while (fim < hoje && guarda++ < 100) fim = somaMeses(fim, meses);
  return fim;
}

/** Situação para a lista: depois de assinado, vira vigente / vencendo (≤ 60 dias) / encerrado. */
export function situacao(c: { status: StatusContrato; vigencia_inicio?: string | null; vigencia_meses?: number | null; renovacao_automatica?: boolean | null }, hoje: string, aviso = 60): SituacaoContrato {
  if (c.status !== "assinado" || !c.vigencia_inicio) return c.status;
  const fim = fimVigencia(c.vigencia_inicio, c.vigencia_meses || 12, c.renovacao_automatica !== false, hoje);
  if (fim < hoje) return "encerrado";
  const dias = Math.round((Date.parse(`${fim}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 86_400_000);
  return dias <= aviso ? "vencendo" : "vigente";
}

export const EVENTO_LABEL: Record<string, string> = {
  criado: "Contrato criado",
  enviado: "Enviado para assinatura",
  reenviado: "Link reenviado",
  link_enviado: "Link enviado",
  aceito_tacito: "Aceito tacitamente (prazo sem resposta)",
  visualizado: "Aberto pelo signatário (CPF conferido)",
  codigo_enviado: "Código de verificação enviado",
  codigo_invalido: "Código de verificação incorreto",
  assinado_contratante: "Assinado pelo CONTRATANTE",
  assinado_contratada: "Assinado pela CONTRATADA",
  assinado_testemunha: "Assinado por testemunha",
  cancelado: "Contrato cancelado",
  recusado: "Recusado pelo signatário",
  importado: "Importado do Autentique",
  importado_gsystem: "Importado do GSystem",
  ligado_gsystem: "Ligado ao documento do GSystem",
  ligado_autentique: "Ligado ao contrato do Autentique (fica só uma linha na lista)",
  desligado_autentique: "Desligado do contrato do Autentique",
  marcado_assinado: "Marcado como assinado",
  marcado_nao_assinado: "Marcado como sem assinatura",
  marcado_aguardando: "Voltou para aguardando assinatura",
  observacao: "Observação",
  ajustado: "Dados do contrato completados",
  pasta: "Pasta alterada",
  categoria: "Categoria alterada",
  reajuste: "Reajuste aplicado",
  reajuste_avisado: "Cliente avisado do reajuste",
};

/** Código de 6 dígitos. */
export function gerarCodigo(rand: () => number = Math.random): string {
  return String(Math.floor(rand() * 1_000_000)).padStart(6, "0");
}

export const MAX_TENTATIVAS_CODIGO = 5;
export const VALIDADE_CODIGO_MIN = 10;

export type BlocoTexto = { tipo: "h2" | "h3" | "p"; texto: string };

/** Volta o HTML gerado por textoParaHtml/montarDocumento para blocos de texto (usado no PDF). */
export function htmlParaBlocos(html: string): BlocoTexto[] {
  const des = (s: string) => s.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const out: BlocoTexto[] = [];
  for (const m of html.matchAll(/<(h2|h3|p)>([\s\S]*?)<\/\1>/g)) {
    const texto = des(m[2]).trim();
    if (texto) out.push({ tipo: m[1] as BlocoTexto["tipo"], texto });
  }
  return out;
}

/** Troca caracteres que a fonte padrão do PDF (WinAnsi) não tem. */
export function textoSeguroPdf(s: string): string {
  return s
    .replace(/[‐-‒]/g, "-")
    .replace(/[-▪-●•]/g, "•")
    .replace(/ /g, " ")
    .replace(/[^\n\t\x20-\x7E¡-ÿ–—‘’“”•…€]/g, "");
}

/** Telefone em formato internacional para o Autentique (+55...). */
export function telefoneInternacional(tel: string): string | null {
  const d = soDigitos(tel);
  if (d.length === 10 || d.length === 11) return `+55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return `+${d}`;
  return null;
}

/**
 * Tipo do evento e id do documento de um aviso (webhook) do Autentique.
 * Aceita os dois formatos da documentação: recurso direto em `event.data`
 * ou dentro de `event.data.object`. Em `signature.*` o documento vem em `data.document`.
 */
export function documentoDoWebhook(ev: any): { tipo: string; docId: string | null } {
  const e = ev?.event ?? ev ?? {};
  const tipo = String(e?.type ?? "");
  const d0 = e?.data ?? {};
  const r = d0 && typeof d0.object === "object" && d0.object !== null ? d0.object : d0;
  const tipoObj = typeof r?.object === "string" ? r.object : tipo.split(".")[0];
  const doc = r?.document;
  const id = tipoObj === "document"
    ? r?.id
    : (typeof doc === "object" && doc !== null ? doc.id : doc) ?? r?.document_id ?? null;
  return { tipo, docId: id ? String(id) : null };
}

// ------------------------------------------------------------------ termos avulsos (migração 0153)
export type TipoDocumento = "contrato" | "termo";
export const TIPO_DOCUMENTO_LABEL: Record<TipoDocumento, string> = { contrato: "Contrato", termo: "Termo" };

export function tipoDoDocumento(c: { tipo_documento?: string | null }): TipoDocumento {
  return c.tipo_documento === "termo" ? "termo" : "contrato";
}

/** "Contrato nº 12" ou "Termo aditivo nº 15" (nome do modelo congelado no termo). */
export function rotuloDocumento(c: { numero: number; tipo_documento?: string | null; modelo_termo_nome?: string | null }): string {
  if (tipoDoDocumento(c) === "contrato") return `Contrato nº ${c.numero}`;
  const nome = String(c.modelo_termo_nome ?? "").trim() || "Termo";
  return `${nome} nº ${c.numero}`;
}

/** Pessoas que assinam um termo anexado: nome e ao menos um canal (e-mail ou WhatsApp) válido, sem repetir. */
export function validarSignatariosTermo(lista: { nome: string; email?: string; telefone?: string }[]): string | null {
  if (!lista.length) return "Informe ao menos uma pessoa para assinar.";
  const vistos = new Set<string>();
  for (const [i, p] of lista.entries()) {
    const quem = p.nome.trim() || `Pessoa ${i + 1}`;
    if (p.nome.trim().length < 3) return `Informe o nome da pessoa ${i + 1}.`;
    const email = String(p.email ?? "").trim();
    const fone = soDigitos(p.telefone);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return `E-mail inválido para ${quem}.`;
    if (fone && !telefoneInternacional(p.telefone ?? "")) return `WhatsApp inválido para ${quem}.`;
    if (!email && !fone) return `Informe e-mail ou WhatsApp de ${quem}.`;
    const chave = email.toLowerCase() || fone;
    if (vistos.has(chave)) return `${quem} está repetido(a).`;
    vistos.add(chave);
  }
  return null;
}

/** Rótulo no meio da frase: "o contrato nº 12", "o termo aditivo nº 15". */
export function rotuloNaFrase(c: { numero: number; tipo_documento?: string | null; modelo_termo_nome?: string | null }): string {
  const r = rotuloDocumento(c);
  return r.charAt(0).toLowerCase() + r.slice(1);
}
