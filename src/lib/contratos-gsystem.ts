/**
 * Regras puras da importação dos contratos anexados nos clientes do GSystem (testadas em contratos-gsystem.test.ts):
 * tipo do documento pelo nome, sinais de assinatura no arquivo (PDF) e situação de cada cliente.
 * Nada aqui faz rede nem banco; quem lê o GSystem e grava é contratos-gsystem.server.ts.
 */

export type TipoAnexo = "contrato" | "adesao" | "aditivo" | "termo" | "proposta" | "distrato" | "documento_empresa" | "outro";
export type Assinatura = "digital" | "plataforma" | "nome" | "escaneado" | "sem_assinatura" | "nao_se_aplica" | "erro";
export type SituacaoCliente = "assinado" | "escaneado" | "sem_assinatura" | "a_ler" | "sem_contrato";

export const TIPO_LABEL: Record<TipoAnexo, string> = {
  contrato: "Contrato", adesao: "Termo de adesão", aditivo: "Aditivo", termo: "Termo", proposta: "Proposta",
  distrato: "Distrato", documento_empresa: "Documento da empresa", outro: "Outro",
};

export const ASSINATURA_LABEL: Record<Assinatura, string> = {
  digital: "Assinatura digital no PDF", plataforma: "Página de plataforma de assinatura", nome: "\"Assinado\" no nome do arquivo",
  escaneado: "Escaneado (conferir)", sem_assinatura: "Sem assinatura", nao_se_aplica: "—", erro: "Não abriu o arquivo",
};

export const SITUACAO_CLIENTE_LABEL: Record<SituacaoCliente, string> = {
  assinado: "Contrato assinado", escaneado: "Contrato escaneado (conferir)", sem_assinatura: "Contrato sem assinatura",
  a_ler: "Contrato ainda não lido", sem_contrato: "Sem contrato",
};

/** Tipos que contam como contrato do cliente (vão para o módulo Contratos). */
export const TIPOS_DE_CONTRATO: TipoAnexo[] = ["contrato", "adesao", "aditivo", "termo"];
export const ehDocumentoDeContrato = (t: TipoAnexo) => TIPOS_DE_CONTRATO.includes(t);

const norm = (s: string | null | undefined) =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();

/** Tipo do documento pelo nome (e observação) do anexo. A ordem importa: distrato e proposta antes de contrato. */
export function tipoDoAnexo(nome: string, observacao?: string | null): TipoAnexo {
  const n = norm(nome);
  const t = `${n} ${norm(observacao)}`;
  if (/\b(distrato|rescisao|rescisorio|cancelamento)\b/.test(t)) return "distrato";
  if (/\b(contrato social|alteracao contratual|consolidacao contratual|constituicao|estatuto|cartao cnpj|procuracao)\b/.test(n)) return "documento_empresa";
  // E-mail sobre a minuta e contrato do próprio cliente com terceiros (locação de veículo) não são o contrato de
  // serviço com a empresa. Certificado de conformidade só fica de fora quando o nome não diz que é o contrato:
  // "Contrato X (autenticado) [conformidade]" é a via assinada fora do nosso fluxo (Felipe, 22/12/2026).
  if (/^(e ?mail|email)\b|\blocacao de veiculo/.test(n)) return "outro";
  if (/\bconformidade\b/.test(n) && !/^contrato\b/.test(n)) return "outro";
  if (/\b(proposta|orcamento)\b/.test(n)) return "proposta";
  if (/\b(aditivo|adendo)\b/.test(n)) return "aditivo";
  if (/\badesao\b/.test(n)) return "adesao";
  if (/\bcontrato\b/.test(n)) return "contrato";
  if (/\btermo\b/.test(n) && !/\b(notificacao|comprovante|boleto)\b/.test(n)) return "termo";
  return "outro";
}

/** O nome já diz que é a via assinada ("[assinado]", "assinada", "ass."). */
export function nomeDizAssinado(nome: string): boolean {
  const n = norm(nome);
  if (/\b(nao assinad|sem assinatura|para assinatura|a assinar)/.test(n)) return false;
  return /\bassinad[oa]s?\b/.test(n);
}

const EXT_EDITAVEL = [".doc", ".docx", ".odt", ".rtf", ".txt", ".xls", ".xlsx"];
const EXT_IMAGEM = [".jpg", ".jpeg", ".png", ".heic", ".webp", ".bmp", ".tif", ".tiff"];

export type EvidenciaPdf = { digital: boolean; plataforma: string | null; temTexto: boolean; imagens: number; paginas: number };

const PLATAFORMAS: [RegExp, string][] = [
  [/autentique/i, "Autentique"], [/clicksign/i, "Clicksign"], [/d4sign/i, "D4Sign"], [/docusign/i, "DocuSign"],
  [/zapsign/i, "ZapSign"], [/adobe\s*(acrobat\s*)?sign/i, "Adobe Sign"], [/assinatura\.?gov|assinador.*iti|gov\.br\/assinatura|assinador gov/i, "Assinador gov.br"],
];
// Frases genéricas ("assinatura eletrônica", "assinado digitalmente", "ICP-Brasil") ficam de fora: aparecem em cláusulas de
// contratos ainda não assinados. Assinatura com certificado (ICP-Brasil, gov.br) aparece como campo /Sig.

/** Bytes → texto latin1 (cada byte vira um caractere) para procurar marcadores sem depender de codificação. */
function latin1(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

/**
 * Procura sinais de assinatura num PDF: campo de assinatura digital (/Type /Sig com /ByteRange), página ou
 * metadados de plataforma de assinatura, texto (operadores Tj/TJ) e imagens (para reconhecer PDF escaneado).
 * `inflar` abre os streams FlateDecode (zlib); quando falha devolve null e o stream é lido como está.
 */
export function evidenciaDoPdf(bytes: Uint8Array, inflar: (b: Uint8Array) => Uint8Array | null, limiteStreams = 400): EvidenciaPdf {
  const bruto = latin1(bytes);
  const partes: string[] = [bruto];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(bruto)) && n < limiteStreams) {
    if (bruto.slice(Math.max(0, m.index - 3), m.index) === "end") continue;
    const ini = m.index + m[0].length;
    const fim = bruto.indexOf("endstream", ini);
    if (fim < 0) break;
    const cab = bruto.slice(Math.max(bruto.lastIndexOf("obj", m.index), m.index - 2000, 0), m.index); // dicionário deste stream
    if (/FlateDecode/.test(cab) && !/\/Subtype\s*\/Image/.test(cab)) {
      const aberto = inflar(bytes.subarray(ini, fim));
      if (aberto) partes.push(latin1(aberto));
      n++;
    }
    re.lastIndex = fim + 9;
  }
  const tudo = partes.join("\n");
  const digital = /\/Type\s*\/Sig\b/.test(tudo) && /\/ByteRange\s*\[/.test(tudo);
  let plataforma: string | null = null;
  for (const [r, nome] of PLATAFORMAS) if (r.test(tudo)) { plataforma = nome; break; }
  const temTexto = /\)\s*Tj\b|\]\s*TJ\b|>\s*Tj\b/.test(tudo);
  const imagens = (tudo.match(/\/Subtype\s*\/Image/g) || []).length;
  const paginas = (bruto.match(/\/Type\s*\/Page\b/g) || []).length;
  return { digital, plataforma, temTexto, imagens, paginas };
}

/** Conclusão sobre a assinatura de um anexo, com a frase que explica o porquê. */
export function assinaturaDoAnexo(a: { nome: string; extensao: string; tipo: TipoAnexo }, pdf: EvidenciaPdf | null, erro?: string | null): { assinatura: Assinatura; evidencia: string } {
  if (!ehDocumentoDeContrato(a.tipo)) return { assinatura: "nao_se_aplica", evidencia: "Não é contrato" };
  const ext = (a.extensao || "").toLowerCase();
  if (pdf?.digital) return { assinatura: "digital", evidencia: `Assinatura digital no PDF${pdf.plataforma ? ` (${pdf.plataforma})` : ""}` };
  if (pdf?.plataforma) return { assinatura: "plataforma", evidencia: `Marcas de ${pdf.plataforma} no PDF` };
  if (nomeDizAssinado(a.nome)) return { assinatura: "nome", evidencia: "O nome do arquivo diz que está assinado" };
  if (EXT_EDITAVEL.includes(ext)) return { assinatura: "sem_assinatura", evidencia: `Arquivo editável (${ext}), não é a via assinada` };
  if (EXT_IMAGEM.includes(ext)) return { assinatura: "escaneado", evidencia: "Foto ou imagem do documento" };
  if (erro) return { assinatura: "erro", evidencia: erro.slice(0, 200) };
  if (pdf && !pdf.temTexto && pdf.imagens > 0) return { assinatura: "escaneado", evidencia: `PDF escaneado (${pdf.imagens} imagem(ns), sem texto)` };
  if (pdf) return { assinatura: "sem_assinatura", evidencia: "PDF sem assinatura digital nem marca de plataforma" };
  return { assinatura: "erro", evidencia: "Arquivo não lido" };
}

/** Status do contrato importado. Escaneado conta como assinado só quando quem importa escolhe. */
export function statusImportado(assinatura: Assinatura, escaneadoComoAssinado: boolean): "assinado" | "nao_assinado" {
  if (assinatura === "digital" || assinatura === "plataforma" || assinatura === "nome") return "assinado";
  if (assinatura === "escaneado" && escaneadoComoAssinado) return "assinado";
  return "nao_assinado";
}

export type DocResumo = { codigo: number; nome: string; tipo: TipoAnexo; assinatura: Assinatura | null; evidencia: string | null; data: string | null; url: string | null; contrato_id: string | null };
export type ClienteResumo = {
  cliente_key: string; nome: string; documento: string; na_carteira: boolean; contrato_cadastro: string | null;
  /** Ativo no GSystem = tem ao menos um rastreador "Vinculado" (é o número que o GSystem mostra como ativos). */
  ativo_gsystem: boolean;
  situacao: SituacaoCliente; documentos: DocResumo[];
};

/** Nome do cliente para casar com o campo Cliente dos equipamentos do GSystem (que vem só com o nome). */
export const chaveNomeCliente = (s: string | null | undefined) =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export type AnexoResumo = { cliente_key: string; tipo: TipoAnexo; assinatura: Assinatura | null };

/** Situação de um cliente pelo melhor documento de contrato que ele tem. */
export function situacaoDoCliente(anexos: AnexoResumo[]): SituacaoCliente {
  const docs = anexos.filter((a) => ehDocumentoDeContrato(a.tipo));
  if (!docs.length) return "sem_contrato";
  if (docs.some((a) => a.assinatura === "digital" || a.assinatura === "plataforma" || a.assinatura === "nome")) return "assinado";
  if (docs.some((a) => a.assinatura === "escaneado")) return "escaneado";
  if (docs.some((a) => a.assinatura == null)) return "a_ler";
  return "sem_assinatura";
}

/** Contagem por situação. */
export function contarSituacoes(situacoes: SituacaoCliente[]): Record<SituacaoCliente, number> {
  const out: Record<SituacaoCliente, number> = { assinado: 0, escaneado: 0, sem_assinatura: 0, a_ler: 0, sem_contrato: 0 };
  for (const s of situacoes) out[s]++;
  return out;
}

/** Anexo da área Clientes vindo do GET /anexos do GSystem → linha do espelho (sem a assinatura). */
export function linhaDoAnexo(x: any): {
  codigo: number; cliente_key: string; nome: string; extensao: string; data_anexo: string | null; url: string | null;
  observacao: string | null; colaborador: string | null; tipo: TipoAnexo;
} | null {
  if (!x || typeof x !== "object" || x.Area !== "Clientes") return null;
  const codigo = Number(x.Codigo);
  const cliente = x.ItemKey == null ? "" : String(x.ItemKey).trim();
  if (!Number.isFinite(codigo) || !cliente || cliente === "0") return null;
  const nome = String(x.Nome || x.DisplayName || "").trim();
  const colab = typeof x.Colaborador === "string" ? x.Colaborador : x.Colaborador?.DisplayName ?? null;
  const data = x.Data ? `${String(x.Data).slice(0, 19)}-03:00` : null;
  return {
    codigo, cliente_key: cliente, nome, extensao: String(x.Extensao || "").toLowerCase(), data_anexo: data,
    url: x.ArquivoUrl || x.BackblazeUrl || null, observacao: x.Observacao || null, colaborador: colab,
    tipo: tipoDoAnexo(nome, x.Observacao),
  };
}
