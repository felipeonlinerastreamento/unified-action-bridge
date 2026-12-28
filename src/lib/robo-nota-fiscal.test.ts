import { describe, expect, test } from "bun:test";
import {
  caminhoFaturasComNotas,
  escolherNota,
  nomeArquivoNota,
  notasDasFaturas,
  notasParaIa,
  parecePdf,
} from "./robo-nota-fiscal";

const resposta = [
  {
    NumeroDocumento: "F-100",
    DataVencimento: "2026-12-10T00:00:00",
    Valor: 189.9,
    NFs: [{ Numero: "000123", PdfUrl: "https://files.gsystem.com.br/nf/123.pdf?sig=abc" }],
  },
  {
    NumeroDocumento: "F-101",
    DataVencimento: "2027-01-10",
    Valor: "189,90",
    NFs: [{ Numero: "130", PdfUrl: null }],
  },
  { NumeroDocumento: "F-102", DataVencimento: "2027-02-10", Valor: 50 },
];

describe("caminhoFaturasComNotas", () => {
  test("limpa o documento e pede notas com PDF por link", () => {
    expect(caminhoFaturasComNotas("12.345.678/0001-90")).toBe("/faturas/12345678000190?incluir_notas_fiscais=true&pdf=url");
  });
});

describe("notasDasFaturas", () => {
  test("junta as notas das faturas, mais recente primeiro", () => {
    const n = notasDasFaturas(resposta);
    expect(n.map((x) => x.numero)).toEqual(["130", "000123"]);
    expect(n[1]).toMatchObject({ faturaNumero: "F-100", vencimento: "2026-12-10", valor: 189.9, pdfUrl: "https://files.gsystem.com.br/nf/123.pdf?sig=abc" });
    expect(n[0].pdfUrl).toBeNull();
    expect(n[0].valor).toBe(189.9);
  });
  test("aceita lista dentro de Items e ignora link que não é https", () => {
    const n = notasDasFaturas({ Items: [{ Valor: 10, NFs: [{ Numero: "9", PdfUrl: "http://x/9.pdf" }] }] });
    expect(n).toHaveLength(1);
    expect(n[0].pdfUrl).toBeNull();
  });
  test("mesma nota em duas faturas aparece uma vez, preferindo a que tem PDF", () => {
    const n = notasDasFaturas([
      { Valor: 10, NFs: [{ Numero: "5" }] },
      { Valor: 10, NFs: [{ Numero: "5", PdfUrl: "https://a/5.pdf" }] },
    ]);
    expect(n).toHaveLength(1);
    expect(n[0].pdfUrl).toBe("https://a/5.pdf");
  });
  test("resposta sem lista ou sem notas dá vazio", () => {
    expect(notasDasFaturas(null)).toEqual([]);
    expect(notasDasFaturas([{ Valor: 10 }])).toEqual([]);
  });
});

describe("escolherNota", () => {
  const notas = notasDasFaturas(resposta);
  test("pelo número, ignorando zeros e pontuação", () => {
    expect(escolherNota(notas, "123")).toMatchObject({ numero: "000123" });
    expect(escolherNota(notas, "nº 0130")).toMatchObject({ numero: "130" });
  });
  test("número que não existe lista as disponíveis", () => {
    const r = escolherNota(notas, "999");
    expect("erro" in r && r.erro).toContain("000123");
  });
  test("sem número: só escolhe sozinho quando há uma nota", () => {
    expect("erro" in escolherNota(notas)).toBe(true);
    expect(escolherNota([notas[0]])).toMatchObject({ numero: "130" });
    expect("erro" in escolherNota([])).toBe(true);
  });
});

describe("apresentação", () => {
  test("nome do arquivo", () => {
    expect(nomeArquivoNota("000123")).toBe("Nota-fiscal-000123.pdf");
    expect(nomeArquivoNota("12/3")).toBe("Nota-fiscal-123.pdf");
  });
  test("a IA não recebe o link do PDF", () => {
    const ia = notasParaIa(notasDasFaturas(resposta));
    expect(JSON.stringify(ia)).not.toContain("https://");
    expect(ia[1].pdf_disponivel).toBe(true);
  });
  test("parecePdf", () => {
    expect(parecePdf(new TextEncoder().encode("%PDF-1.4 ..."))).toBe(true);
    expect(parecePdf(new TextEncoder().encode("<html>"))).toBe(false);
  });
});
