import { describe, expect, test } from "bun:test";
import { ehFinalDaSerie, finalParaBusca, pareceSerieCurta, resolverSerie } from "./serie-final";

describe("final do número", () => {
  test("reconhece o final do número completo", () => {
    expect(ehFinalDaSerie("034415", "202602-00127-0034415")).toBe(true);
    expect(ehFinalDaSerie("0044601", "202605-00140-0044601")).toBe(true);
    expect(ehFinalDaSerie("104788", "00104788")).toBe(true);
  });
  test("não aceita final curto demais nem número diferente", () => {
    expect(ehFinalDaSerie("4415", "202602-00127-0034415")).toBe(false);
    expect(ehFinalDaSerie("034416", "202602-00127-0034415")).toBe(false);
  });
  test("busca prévia e número curto", () => {
    expect(finalParaBusca("202602-00127-0034415")).toBe("34415");
    expect(pareceSerieCurta("034415")).toBe(true);
    expect(pareceSerieCurta("868695063102204")).toBe(false);
  });
});

describe("resolver o número vindo do Seu Instalador", () => {
  const conhecidas = ["202602-00127-0034415", "2231109402", "3231109402", "104788", "868695063102204"];
  test("igual", () => {
    expect(resolverSerie("104788", conhecidas)).toEqual({ tipo: "exato", serie: "104788" });
  });
  test("pelo final, quando só um combina", () => {
    expect(resolverSerie("034415", conhecidas)).toEqual({ tipo: "final", serie: "202602-00127-0034415" });
  });
  test("final repetido não escolhe", () => {
    expect(resolverSerie("109402", conhecidas)).toEqual({ tipo: "ambiguo", series: ["2231109402", "3231109402"] });
  });
  test("número curto sem correspondência fica de fora", () => {
    expect(resolverSerie("555555", conhecidas)).toEqual({ tipo: "nenhum" });
  });
  test("número longo desconhecido entra como está", () => {
    expect(resolverSerie("869731057040016", conhecidas)).toEqual({ tipo: "novo", serie: "869731057040016" });
  });
});
