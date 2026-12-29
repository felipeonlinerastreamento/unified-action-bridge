import { describe, expect, test } from "bun:test";
import {
  AVISO_DO_RESTO, FERRAMENTAS_AGENTE, lerDecisao, mensagemAoChamarOperador, mensagemParcial, promptAgente, resumoDaParcial,
  type MensagemConversa, type RespostaParcial,
} from "./robo-agente";

const cliente = (text: string): MensagemConversa[] => [{ from_me: false, text, created_at: "2026-12-28T10:00:00Z" }];
const parcial = (o: Partial<RespostaParcial> = {}): RespostaParcial => ({
  texto: "Segue o boleto de 10/01, R$ 150,00.", avisoDoResto: "Sobre o valor da câmera, já estou verificando e te retorno por aqui.",
  jaRespondido: "boleto de 10/01", falta: "valor de mais uma câmera", ...o,
});
const DOIS = cliente("me manda o boleto e quanto custa mais uma câmera?");

describe("mais de um pedido na mesma vez", () => {
  test("lê a resposta parcial da IA; sem ela a decisão fica como antes", () => {
    const d: any = lerDecisao("chamar_operador", {
      motivo: "Preço", resumo: "Pediu boleto e preço.", resposta_parcial: " Segue o boleto. ", aviso_do_resto: "Já vejo o valor.", ja_respondido: "boleto", falta_responder: "preço",
    });
    expect(d.parcial).toEqual({ texto: "Segue o boleto.", avisoDoResto: "Já vejo o valor.", jaRespondido: "boleto", falta: "preço" });
    expect("parcial" in lerDecisao("chamar_operador", { motivo: "x", resumo: "y", falta_responder: "z" })).toBe(false);
  });
  test("o cliente recebe a parte que o robô sabe e o aviso sobre o resto", () => {
    expect(mensagemParcial(parcial(), DOIS, false)).toBe("Segue o boleto de 10/01, R$ 150,00.\n\nSobre o valor da câmera, já estou verificando e te retorno por aqui.");
  });
  test("aviso vazio ou que fala em transferir vira o aviso padrão", () => {
    for (const avisoDoResto of ["", "O valor eu não sei, vou transferir você."]) {
      expect(mensagemParcial(parcial({ avisoDoResto }), DOIS, false)?.endsWith(AVISO_DO_RESTO)).toBe(true);
    }
  });
  test("não pergunta 'algo mais?' com um pedido em aberto", () => {
    expect(mensagemParcial(parcial({ texto: "Segue o boleto de 10/01. Posso te ajudar em algo mais?" }), DOIS, false)).toStartWith("Segue o boleto de 10/01.\n\nSobre");
    expect(mensagemParcial(parcial({ texto: "Segue o boleto.\nPosso te ajudar em algo mais?" }), DOIS, false)).toStartWith("Segue o boleto.\n\nSobre");
    expect(mensagemParcial(parcial({ texto: "Posso te ajudar em algo mais?" }), DOIS, false)).toBeNull();
  });
  test("não cumprimenta de novo", () => {
    expect(mensagemParcial(parcial({ texto: "Boa tarde, tudo bem sim.\nSegue o boleto." }), DOIS, true)).toStartWith("Segue o boleto.");
  });
  test("roubo, urgência ou texto proibido: sem resposta parcial, vale a passagem comum", () => {
    expect(mensagemParcial(parcial(), cliente("roubaram meu carro! e me manda o boleto"), false)).toBeNull();
    expect(mensagemParcial(parcial(), cliente("o alarme disparou. e o boleto?"), false)).toBeNull();
    expect(mensagemParcial(parcial({ texto: "Não entendi o segundo pedido." }), DOIS, false)).toBeNull();
    expect(mensagemParcial(null, DOIS, false)).toBeNull();
    expect(mensagemAoChamarOperador({}, "2026-12-28T10:00:00Z", "")).toContain("Só um minutinho");
  });
  test("resumo do operador: o que falta vem primeiro, depois o que já foi respondido", () => {
    expect(resumoDaParcial(parcial(), "Cliente X.", true)).toBe("Falta responder: valor de mais uma câmera\nJá respondido ao cliente: boleto de 10/01\n\nCliente X.");
    const falhou = resumoDaParcial(parcial(), "Já mandei o boleto.", false);
    expect(falhou).toStartWith("Atenção: nada foi respondido ainda.");
    expect(falhou).not.toContain("Já respondido ao cliente");
    expect(resumoDaParcial(undefined, "Cliente X.", true)).toBe("Cliente X.");
  });
  test("a IA recebe a regra e os campos", () => {
    const p = promptAgente({ cliente: null, agora: new Date("2026-12-28T12:00:00Z") });
    expect(p).toContain("Mais de um pedido na mesma vez");
    expect(p).toContain("não use resposta_parcial");
    const campos = Object.keys((FERRAMENTAS_AGENTE.find((f) => f.name === "chamar_operador") as any).input_schema.properties);
    expect(campos).toEqual(expect.arrayContaining(["resposta_parcial", "aviso_do_resto", "ja_respondido", "falta_responder"]));
  });
});
