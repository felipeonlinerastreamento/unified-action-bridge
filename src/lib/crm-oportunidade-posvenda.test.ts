import { describe, expect, test } from "bun:test";
import {
  caminhoAnexoOportunidade,
  lerValorReais,
  mascaraDocumento,
  nomeArquivoSeguro,
  ordenarOportunidadesDoCliente,
  situacaoOportunidade,
  soDigitos,
  tituloOportunidadePosVenda,
} from "./crm-oportunidade-posvenda";

describe("oportunidade × pós-venda", () => {
  test("documento só com dígitos", () => {
    expect(soDigitos("23.770.944/0001-43")).toBe("23770944000143");
    expect(soDigitos(null)).toBe("");
    expect(mascaraDocumento("23770944000143")).toBe("23.770.944/0001-43");
    expect(mascaraDocumento("00076393682")).toBe("000.763.936-82");
    expect(mascaraDocumento("123")).toBe("123");
  });

  test("valor em reais", () => {
    expect(lerValorReais("1.234,56")).toBe(1234.56);
    expect(lerValorReais("R$ 150")).toBe(150);
    expect(lerValorReais("150,5")).toBe(150.5);
    expect(lerValorReais("")).toBeNull();
    expect(lerValorReais("abc")).toBeNull();
    expect(lerValorReais("-10")).toBeNull();
  });

  test("caminho do anexo fica na pasta da oportunidade", () => {
    expect(nomeArquivoSeguro("Reunião com o cliente (v2).pdf")).toBe("Reuniao_com_o_cliente_v2_.pdf");
    expect(nomeArquivoSeguro("???")).toBe("arquivo");
    expect(caminhoAnexoOportunidade("abc-123", "Proposta final.pdf", 1700000000000)).toBe(
      "oportunidades/abc-123/1700000000000_Proposta_final.pdf",
    );
  });

  test("situação e ordem na ficha", () => {
    expect(situacaoOportunidade("won")).toBe("ganha");
    expect(situacaoOportunidade("lost")).toBe("perdida");
    expect(situacaoOportunidade("open")).toBe("aberta");
    expect(situacaoOportunidade(null)).toBe("aberta");
    const lista = [
      { id: "1", status: "won", created_at: "2026-12-10T10:00:00Z" },
      { id: "2", status: "open", created_at: "2026-12-01T10:00:00Z" },
      { id: "3", status: "open", created_at: "2026-12-05T10:00:00Z" },
    ];
    expect(ordenarOportunidadesDoCliente(lista).map((o) => o.id)).toEqual(["3", "2", "1"]);
  });

  test("título da oportunidade criada no pós-venda", () => {
    expect(tituloOportunidadePosVenda("  5 câmeras   veiculares ", "Transportes X")).toBe("5 câmeras veiculares");
    expect(tituloOportunidadePosVenda("", "Transportes X")).toBe("Nova oferta · Transportes X");
    expect(tituloOportunidadePosVenda("x".repeat(300), "A").length).toBe(200);
  });
});
