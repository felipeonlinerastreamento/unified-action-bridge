import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { chaveIntencao, escolherVariacao, juntarSugestao, lerPares, mascarar } from "./bot-aprendizado";

describe("aprendizado do robô", () => {
  it("chave junta nomes parecidos", () => {
    assert.equal(chaveIntencao("Localização do Veículo"), chaveIntencao("localizacao veiculo"));
  });
  it("mascara dados pessoais", () => {
    assert.equal(mascarar("placa ABC1D23, cpf 123.456.789-00, tel (31) 98888-7777"), "placa [placa], cpf [CPF], tel [telefone]");
  });
  it("lê os pares e corrige pacote desconhecido", () => {
    const p = lerPares('ok {"pares":[{"pacote":"xyz","intencao":"Segunda via de boleto","pergunta_cliente":"manda o boleto","resposta_operador":"segue","respostas_sugeridas":["Claro! Já te envio.","Te mando agora 👍"],"palavras_chave":["Boleto","2 via"]},{"pacote":"financeiro","intencao":"","pergunta_cliente":"x","respostas_sugeridas":["a"]}]}');
    assert.equal(p.length, 1);
    assert.equal(p[0].pacote, "outros");
    assert.deepEqual(p[0].palavras_chave, ["boleto", "2 via"]);
  });
  it("junta ocorrências sem repetir", () => {
    const r = juntarSugestao({ exemplos_cliente: ["a"], palavras_chave: ["x"], ocorrencias: 2, respostas: ["R1"], resposta_operador: null },
      { pacote: "financeiro", intencao: "i", pergunta_cliente: "a", resposta_operador: "op", respostas_sugeridas: ["R1", "R2"], palavras_chave: ["x", "y"], produto_relacionado: null });
    assert.deepEqual(r, { exemplos_cliente: ["a"], palavras_chave: ["x", "y"], ocorrencias: 3, respostas: ["R1", "R2"], resposta_operador: "op" });
  });
  it("sorteia uma das versões", () => {
    assert.equal(escolherVariacao("Oi!\n---\nOlá!", () => 0.9), "Olá!");
    assert.equal(escolherVariacao("Só uma"), "Só uma");
  });
});
