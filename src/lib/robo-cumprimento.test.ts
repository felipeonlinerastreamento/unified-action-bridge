import { describe, expect, test } from "bun:test";
import {
  aguardandoTexto,
  comecaComCumprimento,
  ehSoCumprimento,
  jaCumprimentou,
  mensagensDoAtendimentoAtual,
  midiaSemTexto,
  nomeApresentado,
  perguntouComoEsta,
  promptAgente,
  respostaAoCumprimento,
  tirarCumprimento,
  type MensagemConversa,
} from "./robo-agente";

const m = (from_me: boolean, text: string, created_at: string, extra: Partial<MensagemConversa> = {}): MensagemConversa => ({
  from_me, text, created_at, ...extra,
});
const cli = (text: string, at: string, extra: Partial<MensagemConversa> = {}) => m(false, text, at, extra);
const foto = (at: string) => cli("[imagem]", at, { media_type: "image" });
const equipe = (text: string, at: string) => m(true, text, at, { sent_by_user_id: "u1" });
const robo = (text: string, at: string) => m(true, text, at, { is_bot_message: true });

describe("1. cumprimentar uma vez só (17/12: Thiago/ERG e Paula/Raja)", () => {
  test("respostas reais da simulação perdem o cumprimento repetido", () => {
    expect(tirarCumprimento("Boa tarde, tudo bem sim.\nCerto, o endereço fica sem taxa de deslocamento.\nMe confirme por favor, a placa do veículo."))
      .toBe("Certo, o endereço fica sem taxa de deslocamento.\nMe confirme por favor, a placa do veículo.");
    expect(tirarCumprimento("Boa tarde, tudo ótimo e você?\nClaro, vamos agendar a instalação do sensor de fadiga e telemetria."))
      .toBe("Claro, vamos agendar a instalação do sensor de fadiga e telemetria.");
    expect(tirarCumprimento("Olá Paula, tudo ótimo e você?\nRecebi os documentos. Em que posso ajudar?"))
      .toBe("Recebi os documentos. Em que posso ajudar?");
    expect(tirarCumprimento("Olá Paula, tudo ótimo e você?\nVou te ajudar com isso. Me confirme por favor, o CNPJ."))
      .toBe("Vou te ajudar com isso. Me confirme por favor, o CNPJ.");
    expect(tirarCumprimento("Boa tarde, Thiago,\nTudo ótimo e você? Em que posso ajudar?")).toBe("Em que posso ajudar?");
  });
  test("não corta o que não é cumprimento", () => {
    expect(tirarCumprimento("Bom dia, Recebi os documentos.")).toBe("Recebi os documentos.");
    expect(tirarCumprimento("Certo, já gero e te envio aqui.")).toBe("Certo, já gero e te envio aqui.");
    expect(tirarCumprimento("Tudo certo com a placa ABC1D23, ela comunicou hoje.")).toBe("Tudo certo com a placa ABC1D23, ela comunicou hoje.");
  });
  test("resposta que era só cumprimento vira vazia (o robô fica quieto)", () => {
    expect(tirarCumprimento("Boa tarde, tudo ótimo e você?")).toBe("");
  });
  test("já cumprimentou: pelo estado (vale na simulação) ou por mensagem nossa", () => {
    const conversa = [cli("Boa tarde", "2026-12-17T17:47:44Z"), cli("Tudo bem?", "2026-12-17T17:47:44Z")];
    expect(jaCumprimentou({}, conversa)).toBe(false);
    expect(jaCumprimentou({ cumprimentou_em: "2026-12-17T17:47:55Z" }, conversa)).toBe(true);
    expect(jaCumprimentou({}, [...conversa, equipe("_*Derick*_\nBoa tarde Thiago \nTudo joia?", "2026-12-17T17:50:10Z")])).toBe(true);
    expect(jaCumprimentou({}, [...conversa, robo("Boa tarde! Em que posso ajudar?", "2026-12-17T17:48:00Z")])).toBe(true);
    // Cumprimento de um atendimento anterior não conta.
    expect(jaCumprimentou({ cumprimentou_em: "2026-12-16T10:00:00Z" }, conversa)).toBe(false);
  });
  test("o prompt avisa quando já cumprimentou", () => {
    const base = { cliente: null, agora: new Date("2026-12-17T18:00:00Z") };
    expect(promptAgente({ ...base, jaCumprimentou: true })).toContain("JÁ foi cumprimentado");
    expect(promptAgente(base)).not.toContain("JÁ foi cumprimentado");
    expect(comecaComCumprimento("Boa tarde, Thiago,\nEm que posso ajudar?")).toBe(true);
    expect(comecaComCumprimento("_*Paulo*_\nbom dia!\ntudo certo?")).toBe(true);
    expect(comecaComCumprimento("Certo, o endereço fica sem taxa.")).toBe(false);
  });
});

describe("2. esperar o texto depois de foto (17/12: Willians, Cubatão)", () => {
  // bom dia 08:42:05, fotos 08:42:16 / 08:43:43 / 08:43:51, texto 08:44:03.
  const bomDia = cli("bom dia", "2026-12-17T11:42:05Z");
  test("só 'bom dia': espera (cumprimento)", () => {
    expect(aguardandoTexto([bomDia])).toBe("cumprimento");
  });
  test("'bom dia' + fotos sem legenda: espera o texto (mídia)", () => {
    expect(aguardandoTexto([bomDia, foto("2026-12-17T11:42:16Z")])).toBe("midia");
    expect(aguardandoTexto([bomDia, foto("2026-12-17T11:42:16Z"), foto("2026-12-17T11:43:43Z"), foto("2026-12-17T11:43:51Z")])).toBe("midia");
  });
  test("chegou o texto: responde normalmente", () => {
    expect(aguardandoTexto([bomDia, foto("2026-12-17T11:42:16Z"), cli("retirada de câmera e rastreador", "2026-12-17T11:44:03Z")])).toBeNull();
  });
  test("foto com legenda, áudio e localização não esperam", () => {
    expect(aguardandoTexto([cli("placa sem sinal", "2026-12-17T11:42:16Z", { media_type: "image" })])).toBeNull();
    expect(aguardandoTexto([cli("", "2026-12-17T11:42:16Z", { media_type: "audio", transcricao: "o rastreador parou" })])).toBeNull();
    expect(aguardandoTexto([cli("📍 Localização", "2026-12-17T11:42:16Z", { media_type: "location" })])).toBeNull();
  });
  test("só conta o que veio depois da nossa última mensagem", () => {
    const conversa = [cli("preciso de retirada", "2026-12-17T11:40:00Z"), equipe("me mande foto", "2026-12-17T11:41:00Z"), foto("2026-12-17T11:42:00Z")];
    expect(aguardandoTexto(conversa)).toBe("midia");
    expect(midiaSemTexto(foto("2026-12-17T11:42:00Z"))).toBe(true);
    expect(midiaSemTexto(cli("[documento]", "2026-12-17T11:42:00Z", { media_type: "document" }))).toBe(true);
  });
});

describe("3. 'bom dia' de abertura não é despedida (17/12: Lucas, Btec)", () => {
  test("cumprimentos reais de hoje", () => {
    for (const t of ["Bom dia", "bom dia", "Boa tarde blz", "Olá boa tarde!!", "Tudo bem?", "Bom dia pessoal",
      "Olá, tudo bem?\nAqui é a Paula", "Olá, meu nome é Danielle.", "Bom dia Andreia, tudo bem?"]) {
      expect(ehSoCumprimento(t)).toBe(true);
    }
    for (const t of ["Solicito novo atendimento", "Bom dia, preciso do boleto", "Bom dia, placa", "Gostaria de confirmar um agendamento",
      "Só isso mesmo", "obrigado", "tudo bem obrigado pelo retorno"]) {
      expect(ehSoCumprimento(t)).toBe(false);
    }
  });
  test("resposta ao cumprimento abre a conversa e nunca se despede", () => {
    const manha = new Date("2026-12-17T13:07:56Z"); // 10:07 em Brasília
    const r = respostaAoCumprimento({ semente: "57aa2854", agora: manha });
    expect(r.startsWith("Bom dia!")).toBe(true);
    expect(r).toMatch(/ajudar\?$/);
    expect(r).not.toMatch(/só chamar|estamos por aqui|disponha/i);
    const tarde = respostaAoCumprimento({ semente: "x", agora: new Date("2026-12-17T18:45:00Z"), nome: "Paula", perguntouComoEsta: true });
    expect(tarde).toMatch(/^Boa tarde, Paula! Tudo (bem sim, e com você|ótimo, e você)\?/);
    expect(respostaAoCumprimento({ semente: "x", jaCumprimentou: true })).toMatch(/ajudar\?$/);
    expect(nomeApresentado("Olá, tudo bem?\nAqui é a Paula")).toBe("Paula");
    expect(nomeApresentado("Olá, meu nome é Danielle.")).toBe("Danielle");
    expect(nomeApresentado("Bom dia")).toBeNull();
    expect(perguntouComoEsta("Olá, tudo bem?")).toBe(true);
    expect(perguntouComoEsta("Bom dia")).toBe(false);
  });
  test("conversa parada há meses recomeça: o 'Só isso msm' de setembro não entra", () => {
    const conversa = [
      equipe("Algo mais que posso ajudar?", "2026-09-28T15:15:20Z"),
      cli("Só isso msm", "2026-09-28T15:16:51Z"),
      cli("Bom dia", "2026-12-17T13:07:44Z"),
    ];
    expect(mensagensDoAtendimentoAtual(conversa).map((x) => x.text)).toEqual(["Bom dia"]);
    // Parada curta (mesmo dia ou dia seguinte) continua o mesmo atendimento.
    const curta = [cli("preciso de manutenção", "2026-12-16T20:00:00Z"), equipe("amanhã te retorno", "2026-12-16T20:05:00Z"), cli("Bom dia", "2026-12-17T11:00:00Z")];
    expect(mensagensDoAtendimentoAtual(curta)).toHaveLength(3);
  });
});
