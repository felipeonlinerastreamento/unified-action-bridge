/**
 * Nota fiscal pelo robô (modo conversa). Regras puras, testadas em robo-nota-fiscal.test.ts.
 *
 * O GSystem devolve as notas junto com as faturas em aberto:
 *   GET /faturas/{cpfCnpj}?incluir_notas_fiscais=true&pdf=url
 * Cada fatura traz `NFs` com o número (`Numero`) e o link temporário do PDF (`PdfUrl`).
 * Só vêm faturas em aberto que tenham boleto; o PDF é previsto para NFS-e (nota de serviço).
 * O link do PDF nunca vai para a IA: ela vê número, vencimento e valor, e pede o envio pelo número.
 */
import { listaDeFaturas } from "./finance-gsystem";
import { normalizarData, parseValorBR, round2 } from "./finance";

export type NotaDaFatura = {
  numero: string;
  pdfUrl: string | null;
  emissao: string | null;
  faturaNumero: string | null;
  vencimento: string | null;
  valor: number | null;
};

const primeiro = (obj: any, campos: string[]): any => {
  for (const c of campos) {
    const v = obj?.[c];
    if (v !== undefined && v !== null && String(v).trim() !== "") return v;
  }
  return null;
};
const texto = (v: any): string | null => (v == null ? null : String(v).trim() || null);
const data = (v: any): string | null => (v == null ? null : normalizarData(String(v)));

/** Endereço da consulta no GSystem (documento só com números). */
export function caminhoFaturasComNotas(documento: string): string {
  const doc = String(documento ?? "").replace(/\D/g, "");
  return `/faturas/${encodeURIComponent(doc)}?incluir_notas_fiscais=true&pdf=url`;
}

/** Junta as notas de todas as faturas da resposta (sem repetir o mesmo número). */
export function notasDasFaturas(resp: any): NotaDaFatura[] {
  const vistas = new Map<string, NotaDaFatura>();
  for (const f of listaDeFaturas(resp)) {
    const nfs = primeiro(f, ["NFs", "nfs", "Nfs", "NotasFiscais", "notasFiscais", "notas_fiscais"]);
    if (!Array.isArray(nfs)) continue;
    const bruto = primeiro(f, ["Valor", "valor", "ValorTotal", "valorTotal", "ValorOriginal", "ValorDocumento"]);
    const valor = bruto == null ? null : round2(Math.abs(parseValorBR(bruto))) || null;
    const faturaNumero = texto(primeiro(f, ["NumeroDocumento", "numeroDocumento", "Numero", "numero", "NossoNumero", "Key", "Id"]));
    const vencimento = data(primeiro(f, ["DataVencimento", "dataVencimento", "Vencimento", "vencimento"]));
    for (const nf of nfs) {
      const numero = texto(primeiro(nf, ["Numero", "numero", "NumeroNota", "numeroNota", "NumeroNFSe", "Number"]));
      if (!numero) continue;
      const pdfUrl = texto(primeiro(nf, ["PdfUrl", "pdfUrl", "PdfURL", "UrlPdf", "urlPdf", "Pdf", "pdf"]));
      const nota: NotaDaFatura = {
        numero,
        pdfUrl: pdfUrl && /^https:\/\//i.test(pdfUrl) ? pdfUrl : null,
        emissao: data(primeiro(nf, ["DataEmissao", "dataEmissao", "Emissao", "emissao"])),
        faturaNumero,
        vencimento,
        valor,
      };
      const antes = vistas.get(numero);
      if (!antes || (!antes.pdfUrl && nota.pdfUrl)) vistas.set(numero, nota);
    }
  }
  return [...vistas.values()].sort((a, b) => String(b.vencimento ?? "").localeCompare(String(a.vencimento ?? "")));
}

const soDigitos = (s: string) => String(s ?? "").replace(/\D/g, "").replace(/^0+/, "");

/**
 * Qual nota enviar. Com número: a nota com esse número (ignora zeros à esquerda e pontuação).
 * Sem número: só quando existe uma única nota; com várias, a IA precisa perguntar qual.
 */
export function escolherNota(notas: NotaDaFatura[], numero?: string | null): NotaDaFatura | { erro: string } {
  if (!notas.length) return { erro: "Não há nota fiscal nas faturas em aberto deste cliente." };
  const pedido = soDigitos(String(numero ?? ""));
  if (pedido) {
    const achada = notas.find((n) => soDigitos(n.numero) === pedido);
    return achada ?? { erro: `Nota ${numero} não está entre as faturas em aberto. Notas disponíveis: ${notas.map((n) => n.numero).join(", ")}.` };
  }
  if (notas.length === 1) return notas[0];
  return { erro: `Há ${notas.length} notas (${notas.map((n) => n.numero).join(", ")}). Pergunte ao cliente qual (pelo vencimento ou número).` };
}

/** Nome do arquivo que o cliente recebe no WhatsApp. */
export function nomeArquivoNota(numero: string): string {
  const limpo = String(numero ?? "").replace(/[^0-9A-Za-z-]/g, "") || "nota";
  return `Nota-fiscal-${limpo}.pdf`;
}

/** O que a IA vê da lista (sem o link do PDF). */
export function notasParaIa(notas: NotaDaFatura[]) {
  return notas.map((n) => ({
    numero: n.numero,
    emissao: n.emissao,
    vencimento_fatura: n.vencimento,
    valor_fatura: n.valor,
    pdf_disponivel: !!n.pdfUrl,
  }));
}

/** O arquivo baixado parece um PDF? (cabeçalho %PDF) */
export function parecePdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}
