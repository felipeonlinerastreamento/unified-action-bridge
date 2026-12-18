import { describe, expect, test } from "bun:test";
import {
  aguardaRetorno, aplicarVariaveis, intervaloValido, mensagensDoComando, progressoDaSequencia, situacaoDaSequencia, comandoServeModelo, dataSmsMarket, lerConsultaStatus, mesmoNumero, numeroParaSms,
  formatarTelefone, lerNumerosAvulsos, lerSaldo, numeroSaldo, partesSms, proximaSituacao, situacaoDoStatus, totaisPorSituacao,
} from "./configurador";

describe("configurador: status", () => {
  test("código da SMSMarket vira situação do painel", () => {
    expect(situacaoDoStatus(0)).toBe("enviado");
    expect(situacaoDoStatus(1)).toBe("entregue");
    expect(situacaoDoStatus(2)).toBe("entregue");
    expect(situacaoDoStatus(4)).toBe("respondido");
    expect(situacaoDoStatus(-1)).toBe("na_fila");
    expect(situacaoDoStatus(3)).toBe("na_fila");
    expect(situacaoDoStatus(-2)).toBe("falha");
    expect(situacaoDoStatus(9)).toBe("falha");
    expect(situacaoDoStatus(7)).toBe("falha");
  });
  test("avisos fora de ordem não voltam a situação", () => {
    expect(proximaSituacao("entregue", "enviado")).toBe("entregue");
    expect(proximaSituacao("enviado", "entregue")).toBe("entregue");
    expect(proximaSituacao("entregue", "falha")).toBe("entregue");
    expect(proximaSituacao("enviado", "falha")).toBe("falha");
    expect(proximaSituacao("falha", "enviado")).toBe("falha");
    expect(proximaSituacao("falha", "entregue")).toBe("entregue");
    expect(proximaSituacao("respondido", "falha")).toBe("respondido");
    expect(proximaSituacao("na_fila", "respondido")).toBe("respondido");
    expect(aguardaRetorno("enviado")).toBe(true);
    expect(aguardaRetorno("entregue")).toBe(false);
  });
  test("totais", () => {
    const t = totaisPorSituacao([{ situacao: "falha" }, { situacao: "entregue" }, { situacao: "entregue" }]);
    expect(t.entregue).toBe(2);
    expect(t.falha).toBe(1);
    expect(t.total).toBe(3);
  });
});

describe("configurador: número e texto", () => {
  test("número do chip para a API", () => {
    expect(numeroParaSms("(19) 99876-5432")).toBe("19998765432");
    expect(numeroParaSms("+55 31 3623-2190")).toBe("3136232190");
    expect(numeroParaSms("031998765432")).toBe("31998765432");
    expect(numeroParaSms("998765432")).toBeNull();
    expect(numeroParaSms(null)).toBeNull();
  });
  test("mesmo número com e sem 55", () => {
    expect(mesmoNumero("5519998765432", "(19) 99876-5432")).toBe(true);
    expect(mesmoNumero("19998765432", "21998765432")).toBe(false);
  });
  test("partes do SMS", () => {
    expect(partesSms("APN,claro.com.br#")).toEqual({ partes: 1, caracteres: 17, especial: false });
    expect(partesSms("a".repeat(161)).partes).toBe(2);
    expect(partesSms("ação").especial).toBe(true);
    expect(partesSms("é".repeat(71)).partes).toBe(2);
  });
  test("variáveis e modelo", () => {
    expect(aplicarVariaveis("SERVER,{imei},{serie}#", { equipamento: "8627", serie: "001", modelo: "J16" })).toBe("SERVER,8627,001#");
    expect(comandoServeModelo(null, "J16")).toBe(true);
    expect(comandoServeModelo("j16", "J16")).toBe(true);
    expect(comandoServeModelo("J-R12", "J16")).toBe(false);
  });
});

describe("configurador: retorno da API", () => {
  test("consulta de status em formatos diferentes", () => {
    expect(lerConsultaStatus([{ id: 5, campaign_id: "a", status: "1", date: "2026-12-17 10:00:00" }])).toEqual([{ id: "5", campanha: "a", status: 1, data: "2026-12-17 10:00:00" }]);
    expect(lerConsultaStatus({ messages: [{ id: "7", status: -2 }] })[0]).toMatchObject({ id: "7", status: -2 });
    expect(lerConsultaStatus({ responseCode: "200" })).toEqual([]);
  });
  test("data da SMSMarket em Brasília", () => {
    expect(dataSmsMarket("2026-12-17 10:00:00")).toBe("2026-12-17T13:00:00.000Z");
    expect(dataSmsMarket("")).toBeNull();
  });
});

describe("configurador: sequência (uma linha = um SMS)", () => {
  test("linhas do comando", () => {
    expect(mensagensDoComando("APN,claro.com.br#\n\n  SERVER,1,x.com,5000#  \r\nRESET#")).toEqual(["APN,claro.com.br#", "SERVER,1,x.com,5000#", "RESET#"]);
    expect(mensagensDoComando("")).toEqual([]);
    expect(intervaloValido("10")).toBe(10);
    expect(intervaloValido(1)).toBe(5);
    expect(intervaloValido("x")).toBe(10);
  });
  test("situação e progresso", () => {
    const e = (etapa: number, situacao: any) => ({ etapa, etapas: 3, situacao });
    expect(situacaoDaSequencia([e(1, "entregue"), e(2, "enviado"), e(3, "pendente")])).toBe("pendente");
    expect(situacaoDaSequencia([e(1, "entregue"), e(2, "entregue"), e(3, "enviado")])).toBe("enviado");
    expect(situacaoDaSequencia([e(1, "entregue"), e(2, "falha"), e(3, "falha")])).toBe("falha");
    expect(situacaoDaSequencia([e(1, "entregue"), e(2, "respondido"), e(3, "entregue")])).toBe("respondido");
    expect(progressoDaSequencia([e(1, "entregue"), e(2, "enviado"), e(3, "pendente")])).toEqual({ total: 3, saiu: 2, chegou: 1 });
  });
});

describe("saldo da SMSMarket", () => {
  test("formato da documentação", () => {
    expect(lerSaldo({ success: true, responseCode: "200", sms: "7289", whatsapp: "606", expiration: "2027-03-30 23:59:59" }))
      .toEqual({ sms: 7289, validade: "2027-03-30 23:59:59" });
  });
  test("formato real da conta (balance_1 = SMS)", () => {
    expect(lerSaldo({ success: true, balance_1: "429", balance_2: "429", balance_3: "0", balance_4: "0", expiration: "2027-11-30 23:59:59", responseCode: "200" }))
      .toEqual({ sms: 429, validade: "2027-11-30 23:59:59" });
  });
  test("milhar com ponto ou vírgula e decimal brasileiro", () => {
    expect(numeroSaldo("7.289")).toBe(7289);
    expect(numeroSaldo("7,289")).toBe(7289);
    expect(numeroSaldo("1.234,00")).toBe(1234);
    expect(numeroSaldo(15)).toBe(15);
    expect(numeroSaldo("")).toBeNull();
  });
  test("dentro de data, em vetor ou com outro nome", () => {
    expect(lerSaldo({ data: { sms: 10 } }).sms).toBe(10);
    expect(lerSaldo([{ balance: "20" }]).sms).toBe(20);
    expect(lerSaldo({ saldo: "30" }).sms).toBe(30);
    expect(lerSaldo({ success: true }).sms).toBeNull();
  });
});

describe("números fora do cadastro", () => {
  test("lê vários formatos e separa os inválidos", () => {
    expect(lerNumerosAvulsos("(31) 99999-1234\n31988887777, +55 31 3333-4444; 123\n31999991234"))
      .toEqual({ validos: ["31999991234", "31988887777", "3133334444"], invalidos: ["123"] });
  });
  test("formata com DDD", () => {
    expect(formatarTelefone("31999991234")).toBe("(31) 99999-1234");
    expect(formatarTelefone("3133334444")).toBe("(31) 3333-4444");
  });
});
