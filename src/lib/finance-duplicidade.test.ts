import { describe, expect, test } from "bun:test";
import { cnpjValido, completarPrincipal, gruposDuplicados, guiaSuspeita, mesmaCobranca, parDistinto, triarDocumento, type Cobranca } from "./finance-duplicidade";

const L1 = "34191090080000000000100000000001100000000100000", L2 = "00190000090000000000200000000002200000000100000";
const DOC = "11222333000181", OUTRO = "11444777000161";
const c = (id: string, x: Partial<Cobranca> = {}): Cobranca => ({ id, status: "aberto", origem: "email", valor: 1000, vencimento: "2026-12-28", documento_contraparte: DOC, contraparte: "Fornecedor A", numero_documento: "77", linha_digitavel: null, aprovacao: "pendente", created_at: `2026-12-0${id.length}T10:00:00Z`, ...x });

describe("cobranças repetidas", () => {
  test("mesma nota em três e-mails mais a previsão: fica a aprovada e as outras viram cópia", () => {
    const g = gruposDuplicados([c("prev", { origem: "bomcontrole", valor: 990, vencimento: "2026-12-25", numero_documento: null, aprovacao: null }), c("bol", { linha_digitavel: L1 }), c("ok", { aprovacao: "aprovado" }), c("re")]);
    expect(g).toHaveLength(1);
    expect(g[0].principal.id).toBe("ok");
    expect(Object.fromEntries(g[0].copias.map((x) => [x.lanc.id, x.certeza]))).toEqual({ bol: "certa", re: "certa", prev: "provavel" });
  });
  test("parcelas da mesma nota e mensalidades iguais não são repetidas", () => {
    expect(mesmaCobranca(c("a"), c("b", { vencimento: "2027-01-28" }))).toBeNull();
    expect(mesmaCobranca(c("a", { linha_digitavel: L1 }), c("b", { linha_digitavel: L2, numero_documento: "78" }))).toBeNull();
    expect(mesmaCobranca(c("a"), c("b", { numero_documento: "78" }))).toBeNull();
    expect(mesmaCobranca(c("a"), c("b", { documento_contraparte: OUTRO }))).toBeNull();
  });
  test("linha digitável igual com pontuação diferente é o mesmo boleto", () => {
    expect(mesmaCobranca(c("a", { linha_digitavel: L1, numero_documento: null }), c("b", { linha_digitavel: `${L1.slice(0, 5)}.${L1.slice(5, 20)} ${L1.slice(20)}`, documento_contraparte: null, contraparte: "x" }))?.certeza).toBe("certa");
  });
  test("mesma nota com boleto diferente não junta sozinha e avisa", () => {
    const g = gruposDuplicados([c("a", { linha_digitavel: L1 }), c("bb", { linha_digitavel: L2 })]);
    expect(g[0].copias[0].certeza).toBe("provavel");
    expect(g[0].alerta).toContain("boletos diferentes");
  });
  test("notas que somam o boleto entram no grupo dele", () => {
    const g = gruposDuplicados([c("n1", { valor: 585, vencimento: null, numero_documento: "21" }), c("n2", { valor: 1.7, numero_documento: "69" }), c("bol", { valor: 586.7, numero_documento: "900", linha_digitavel: L1 })]);
    expect(g).toHaveLength(1);
    expect(g[0].principal.id).toBe("bol");
    expect(g[0].copias.map((x) => x.lanc.id).sort()).toEqual(["n1", "n2"]);
  });
  test("previsão já paga fica, e a cobrança do e-mail vira cópia; duas pagas não formam grupo", () => {
    const g = gruposDuplicados([c("prev", { origem: "bomcontrole", status: "pago" }), c("e", { aprovacao: "aprovado" })]);
    expect(g[0].principal.id).toBe("prev");
    expect(gruposDuplicados([c("prev", { origem: "bomcontrole", status: "pago" }), c("e", { status: "pago" })])).toHaveLength(0);
  });
  test("contas marcadas como diferentes não voltam, e cancelada não conta", () => {
    expect(gruposDuplicados([c("a"), c("bb")], new Set([parDistinto("bb", "a")]))).toHaveLength(0);
    expect(gruposDuplicados([c("a"), c("bb", { status: "cancelado" })])).toHaveLength(0);
  });
  test("quem fica recebe boleto e PDF da cópia, nunca o valor da previsão", () => {
    const r = completarPrincipal({ ...c("a"), arquivo_nome: "image.png", categoria_id: null }, [{ ...c("b", { linha_digitavel: L1 }), arquivo_nome: "boleto.pdf", arquivo_path: "x/boleto.pdf" }, { ...c("p", { origem: "bomcontrole", valor: 990 }), categoria_id: "cat", valor_bruto: 5 }]);
    expect(r).toEqual({ linha_digitavel: L1, tipo_documento: "boleto", arquivo_path: "x/boleto.pdf", arquivo_nome: "boleto.pdf", categoria_id: "cat" });
  });
});

describe("documento que não é conta nossa", () => {
  const base = { natureza: "pagar", emitente: OUTRO, pagador: DOC, valor: 100, tipoDocumento: "boleto", soImagem: false, lido: true, temXml: false, nossosCnpj: [DOC] };
  test("cobrança nossa é lançada, inclusive sem pagador legível ou com CNPJ mal lido", () => {
    expect(triarDocumento(base).acao).toBe("lancar");
    expect(triarDocumento({ ...base, pagador: null }).acao).toBe("lancar");
    expect(triarDocumento({ ...base, pagador: "11444777000199" }).acao).toBe("lancar");
  });
  test("outra empresa, cliente e informativo ficam separados", () => {
    expect(triarDocumento({ ...base, emitente: "19131243000197", pagador: OUTRO })).toMatchObject({ acao: "separar", tipo: "nao_pertence" });
    expect(triarDocumento({ ...base, emitente: DOC, pagador: OUTRO })).toMatchObject({ acao: "separar", tipo: "nao_pertence" });
    expect(triarDocumento({ ...base, natureza: "receber" })).toMatchObject({ acao: "separar" });
    expect(triarDocumento({ ...base, natureza: "informativo" })).toMatchObject({ acao: "separar", tipo: "nao_cobranca" });
  });
  test("assinatura é ignorada; fatura em PDF que não deu para ler continua na fila", () => {
    expect(triarDocumento({ ...base, valor: 0, soImagem: true, tipoDocumento: "fatura" }).acao).toBe("ignorar");
    expect(triarDocumento({ ...base, valor: 0, natureza: "informativo", tipoDocumento: "outro" }).acao).toBe("ignorar");
    expect(triarDocumento({ ...base, valor: 0, lido: false, tipoDocumento: null }).acao).toBe("lancar");
  });
  test("guia de imposto com boleto bancário é suspeita", () => {
    expect(guiaSuspeita({ contraparte: "Receita Federal", descricao: "DAS 11/2026", linha_digitavel: L1 })).toContain("Não pague");
    expect(guiaSuspeita({ contraparte: "Receita Federal", descricao: "DAS", linha_digitavel: `8${L1}` })).toBeNull();
    expect(guiaSuspeita({ contraparte: "Oficina", descricao: "Revisão das câmeras", linha_digitavel: L1 })).toBeNull();
  });
  test("cnpj", () => { expect(cnpjValido(DOC)).toBe(true); expect(cnpjValido("11222333000182")).toBe(false); });
});
