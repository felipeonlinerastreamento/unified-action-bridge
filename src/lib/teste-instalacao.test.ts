import { describe, expect, test } from "bun:test";
import {
  compararCan, conversaDeTecnico, dataMovias, eventosMoviasDoEquipamento, decidirTeste, ehCamera, haQuanto, idsDoCadastro, idsDoTexto, informacoesDosCampos, lerPedido,
  montarResposta, placaDoTexto, plataformaDoCadastro, variantesId, type ResultadoTeste,
} from "@/lib/teste-instalacao";
import { ultimaPosicao, nomearTelemetrias, dicionarioTelemetrias, acharToken, maiorLista } from "@/lib/systemsat";

const AGORA = Date.parse("2026-12-19T15:00:00-03:00");

describe("lerPedido", () => {
  test("mensagem real de manutenção: pega o ID novo, não o retirado", () => {
    const t = "Manutenção de telemetria \n(Troca de módulo e leitora)\nPlaca: OPR2G64\nID retirado: 099048\nID novo: 093126";
    const p = lerPedido(t);
    expect(p.placa).toBe("OPR2G64");
    expect(p.equipamento).toBe("093126");
    expect(p.retirado).toBe("099048");
    expect(p.pedeTeste).toBe(false);
  });
  test("placa com traço e IMEI rotulado", () => {
    const p = lerPedido("Instalação concluída placa abc-1234 IMEI 862798050653779, pode testar");
    expect(p.placa).toBe("ABC1234");
    expect(p.equipamento).toBe("862798050653779");
    expect(p.pedeTeste).toBe(true);
  });
  test("ignição ligada", () => {
    expect(lerPedido("Ignição ligada").ignicaoLigada).toBe(true);
    expect(lerPedido("liguei a ignição, confere ligar favor").ignicaoLigada).toBe(true);
    expect(lerPedido("ignição desligada").ignicaoLigada).toBe(false);
  });
  test("número solto numa linha vale como ID; telefone com DDD não", () => {
    expect(idsDoTexto("RTO5C12\n104802").novo).toBe("104802");
    expect(idsDoTexto("me liga 31999998888").novo).toBe(null);
  });
  test("ID com letras (YUV)", () => {
    expect(idsDoTexto("ID: CH9783634").novo).toBe("CH9783634");
  });
  test("placa não é confundida com ID", () => {
    expect(placaDoTexto("ID 093126 placa RTO5C12")).toBe("RTO5C12");
    expect(idsDoTexto("equipamento RTO5C12").novo).toBe(null);
  });
});

describe("decidirTeste", () => {
  test("'Iniciar teste' junta placa e ID da mensagem anterior", () => {
    const anterior = "Manutenção de telemetria\nPlaca: OPR2G64\nID retirado: 099048\nID novo: 093126";
    const d = decidirTeste("Iniciar teste", ["Bom dia, no local", anterior]);
    expect(d).toMatchObject({ placa: "OPR2G64", equipamento: "093126", retirado: "099048", motivo: "pedido" });
  });
  test("dados completos de instalação já disparam", () => {
    const d = decidirTeste("Instalação feita\nPlaca: QWE1A23\nID: 104791", []);
    expect(d?.motivo).toBe("dados");
  });
  test("conversa comum não dispara", () => {
    expect(decidirTeste("Bom dia, no local", [])).toBe(null);
    expect(decidirTeste("Placa ABC1234 está parada?", [])).toBe(null);
  });
  test("pedido sem placa nem ID não dispara", () => {
    expect(decidirTeste("Iniciar teste", ["Bom dia"])).toBe(null);
  });
  test("'ignição ligada' depois dos dados", () => {
    const d = decidirTeste("Ignição ligada", ["Placa RTO5C12\nID 104802"]);
    expect(d).toMatchObject({ placa: "RTO5C12", equipamento: "104802", motivo: "ignicao" });
  });
});

describe("conversaDeTecnico", () => {
  test("grupo, nome de técnico ou telefone de técnico", () => {
    expect(conversaDeTecnico("Via tecnologia", true)).toBe(true);
    expect(conversaDeTecnico("Murilo Guedes - Técnico de CrixásGO", false)).toBe(true);
    expect(conversaDeTecnico("Calebe / Seu Instalador", false)).toBe(true);
    expect(conversaDeTecnico("Paloma - Supervisora", false)).toBe(false);
    expect(conversaDeTecnico("Paloma", false, true)).toBe(true);
  });
});

describe("CAN", () => {
  test("nomes da Systemsat e da YUV viram as informações do menu Instalação", () => {
    expect(informacoesDosCampos([
      "ListTelemetry.RPM [16]", "ListTelemetry.Odômetro [322]", "ListTelemetry.Horímetro [12]",
      "ListTelemetry.Nível de combustível [5]", "ListTelemetry.Temperatura do motor [7]", "engine_rpm", "coolant_temp_c",
    ])).toEqual(["horimetro", "hodometro", "rpm", "combustivel_nivel", "temperatura_motor"]);
  });
  test("compara com o esperado", () => {
    expect(compararCan(["rpm", "horimetro"], ["rpm", "hodometro"])).toEqual({ ok: ["rpm"], faltam: ["horimetro"], extras: ["hodometro"] });
  });
});

const base: ResultadoTeste = {
  placa: "OPR2G64", equipamento: "093126", retirado: null, modeloEquipamento: "J-R12", veiculo: "Mercedes-Benz O-500",
  rastreador: { plataforma: "Systemsat", ultimaEm: new Date(AGORA - 60_000).toISOString(), online: null, ignicao: true, can: ["rpm", "hodometro"], camposCan: 2 },
  erroRastreador: null, esperado: { itens: ["rpm", "hodometro", "horimetro"], fonte: "a instalação registrada de Mercedes O-500" },
  camera: { modelo: "JC400D", online: true, ultimaEm: null },
};

describe("montarResposta", () => {
  test("mostra o que sobe e o que falta", () => {
    const t = montarResposta(base, AGORA);
    expect(t).toContain("_*Teste automático*_");
    expect(t).toContain("Placa OPR2G64 · ID 093126 (J-R12, Systemsat)");
    expect(t).toContain("✅ Comunicação: última posição há 1 min");
    expect(t).toContain("✅ Ignição: ligada");
    expect(t).toContain("✅ CAN subindo: Hodômetro, RPM");
    expect(t).toContain("⚠️ Falta na CAN: Horímetro");
    expect(t).toContain("✅ Câmera JC400D: online");
    expect(t).toContain("me manda \"iniciar teste\" de novo");
  });
  test("tudo certo", () => {
    const t = montarResposta({ ...base, esperado: { itens: ["rpm"], fonte: "x" } }, AGORA);
    expect(t).toContain("Do lado da plataforma está tudo certo");
  });
  test("ignição desligada pede para ligar", () => {
    const t = montarResposta({ ...base, rastreador: { ...base.rastreador!, ignicao: false } }, AGORA);
    expect(t).toContain("❌ Ignição: aparece desligada");
    expect(t).toContain("Liga a ignição");
  });
  test("posição antiga: avisa que não atualizou, sem ignição nem CAN", () => {
    const t = montarResposta({ ...base, rastreador: { ...base.rastreador!, ultimaEm: new Date(AGORA - 3 * 3_600_000).toISOString(), ignicao: false } }, AGORA);
    expect(t).toContain("⏳ A posição ainda não atualizou (última há 3 h).");
    expect(t).toContain("Confere o LED dos equipamentos e desliga e liga a ignição.");
    expect(t).toContain("me manda \"ignição ligada\" que eu sigo com o teste");
    expect(t).not.toContain("Ignição: ");
    expect(t).not.toContain("CAN");
    expect(t).not.toContain("Liga a ignição e");
  });
  test("sem nenhuma posição recente", () => {
    const t = montarResposta({ ...base, rastreador: null, semPosicao: true, erroRastreador: "a placa OPR2G64 não tem posição" }, AGORA);
    expect(t).toContain("⏳ A posição ainda não atualizou.");
    expect(t).toContain("LED");
    expect(t).not.toContain("Rastreador:");
  });
  test("placa fora do GSystem e sem ID: pede o ID em vez de dizer sem comunicação", () => {
    const t = montarResposta({ ...base, rastreador: null, semPosicao: false, naoIdentificado: true, erroRastreador: "não achei a placa PYV1940 no GSystem, então não sei qual é o equipamento. Informe o ID do equipamento e teste de novo" }, AGORA);
    expect(t).toContain("Informe o ID do equipamento");
    expect(t).not.toContain("A posição ainda não atualizou");
  });
  test("sem leitura do rastreador", () => {
    const t = montarResposta({ ...base, rastreador: null, erroRastreador: "não achei o equipamento na YUV" }, AGORA);
    expect(t).toContain("⚠️ Rastreador: não achei o equipamento na YUV");
  });
  test("campos de CAN sem nome reconhecido não viram falta", () => {
    const t = montarResposta({ ...base, rastreador: { ...base.rastreador!, can: [], camposCan: 3 } }, AGORA);
    expect(t).toContain("3 campo(s) subindo");
    expect(t).not.toContain("Falta na CAN");
  });
});

describe("apoio", () => {
  test("plataforma do cadastro do GSystem", () => {
    expect(plataformaDoCadastro("Systemsat")).toBe("systemsat");
    expect(plataformaDoCadastro("Foco Na Via")).toBe("yuv");
    expect(plataformaDoCadastro("Movias")).toBe("movias");
    expect(plataformaDoCadastro("Fulltrack")).toBe(null);
  });
  test("ID com e sem zero à esquerda", () => {
    expect(variantesId("093126")).toEqual(["093126", "93126"]);
  });
  test("câmera pelo modelo", () => {
    expect(ehCamera("JC400D")).toBe(true);
    expect(ehCamera("G40 Pro")).toBe(true);
    expect(ehCamera("J-R12")).toBe(false);
  });
  test("haQuanto", () => {
    expect(haQuanto(new Date(AGORA - 3 * 3_600_000).toISOString(), AGORA)).toBe("há 3 h");
    expect(haQuanto(null, AGORA)).toBe("sem registro");
  });
});

describe("systemsat", () => {
  test("última posição com ignição e telemetria nomeada", () => {
    const dic = dicionarioTelemetrias([{ TelemetryId: 16, Name: "RPM" }, { TelemetryId: 322, Name: "Odômetro" }]);
    const regs = nomearTelemetrias([
      { EventDate: "2026-12-19T14:50:00", Ignition: false, ListTelemetry: { "16": 0 } },
      { EventDate: "2026-12-19T14:59:00", Ignition: true, ListTelemetry: { "16": 800, "322": 224174 } },
    ], dic);
    const p = ultimaPosicao(regs)!;
    expect(p.ignicao).toBe(true);
    expect(new Date(p.em!).toISOString()).toBe("2026-12-19T17:59:00.000Z");
    expect(informacoesDosCampos(p.campos)).toEqual(["hodometro", "rpm"]);
  });
  test("token e lista", () => {
    expect(acharToken({ data: { accessToken: "x".repeat(30) } })).toBe("x".repeat(30));
    expect(maiorLista({ Data: { Items: [{ a: 1 }, { a: 2 }] } }).length).toBe(2);
  });
});

describe("movias", () => {
  test("data em UTC", () => {
    expect(dataMovias("19/12/2026 17:59:00")).toBe("2026-12-19T17:59:00.000Z");
    expect(dataMovias("ontem")).toBe(null);
  });
  test("eventos do equipamento pela série (com zero à esquerda) ou pela placa", () => {
    const itens = [
      { device: { serial: "93126" }, licensePlate: "XXX0000", dhTracking: "19/12/2026 17:00:00" },
      { device: { serial: "11111" }, licensePlate: "OPR-2G64", dhTracking: "19/12/2026 17:01:00" },
      { device: { serial: "22222" }, licensePlate: "ABC1234", dhTracking: "19/12/2026 17:02:00" },
    ];
    expect(eventosMoviasDoEquipamento(itens, "093126", null).length).toBe(1);
    expect(eventosMoviasDoEquipamento(itens, null, "OPR2G64").length).toBe(1);
    expect(eventosMoviasDoEquipamento(itens, "093126", "OPR2G64").length).toBe(2);
    expect(eventosMoviasDoEquipamento(itens, "99999", "ZZZ9999").length).toBe(0);
  });
});

describe("idsDoCadastro", () => {
  test("serial escrito e IMEI, sem vazios nem repetidos", () => {
    expect(idsDoCadastro("202604-00135-0040003", "868695063104036", "202604-00135-0040003")).toEqual(["202604-00135-0040003", "868695063104036"]);
    expect(idsDoCadastro(" 120023 ", "", null, undefined)).toEqual(["120023"]);
  });
});

import { nomeDoCampo, valoresCan } from "@/lib/teste-instalacao";
import { achatar, ultimaPosicao } from "@/lib/systemsat";

describe("valores da CAN para o app do técnico", () => {
  test("hodômetro, temperatura e RPM com unidade; reconhecidos primeiro, sem repetir", () => {
    const v = valoresCan([
      ["ListTelemetry.Temperatura do líquido de arrefecimento [12]", 87],
      ["ListTelemetry.Odômetro CAN [322]", 224174.6],
      ["ListTelemetry.RPM [4]", "1450"],
      ["ListTelemetry.Hodômetro GPS [5]", 1],
      ["ListTelemetry.Sensor X [99]", 3.5],
      ["ListTelemetry.Vazio [7]", ""],
    ]);
    expect(v.map((x) => x.nome)).toEqual(["Hodômetro", "RPM", "Temperatura do motor", "Sensor X"]);
    expect(v.find((x) => x.info === "hodometro")?.valor).toBe("224.175 km");
    expect(v.find((x) => x.info === "temperatura_motor")?.valor).toBe("87 °C");
    expect(v.find((x) => x.info === "rpm")?.numero).toBe(1450);
  });
  test("nome do campo vem dos colchetes ou do último pedaço", () => {
    expect(nomeDoCampo("Telemetria[Pressão do turbo].Value")).toBe("Pressão do turbo");
    expect(nomeDoCampo("ListTelemetry.Sensor X [99]")).toBe("Sensor X");
  });
  test("ultimaPosicao devolve os valores dos campos de telemetria", () => {
    const p = ultimaPosicao([{ EventDate: "2026-12-28T10:00:00", ListTelemetry: { "Horímetro [16]": 9471.25 } }]);
    expect(p?.valores).toEqual([["ListTelemetry.Horímetro [16]", 9471.25]]);
    expect(achatar({ a: 1 }).get("a")).toBe(1);
  });
});

import { gpsDoRegistro } from "@/lib/rastreio";

describe("posição de GPS para o app do técnico", () => {
  test("a última posição da Systemsat leva as coordenadas do registro mais recente", () => {
    const p = ultimaPosicao([
      { EventDate: "2026-12-28T10:00:00", Latitude: -19.1, Longitude: -43.1 },
      { EventDate: "2026-12-28T10:05:00", Latitude: "-19,75", Longitude: "-43,93", Address: "Rua A", Speed: 12 },
    ]);
    expect(p?.gps).toEqual({ lat: -19.75, lng: -43.93, endereco: "Rua A", velocidade: 12 });
  });
  test("campos um nível abaixo, sem coordenadas e 0,0 (sem sinal)", () => {
    expect(gpsDoRegistro({ position: { latitude: -20, longitude: -44 } })).toEqual({ lat: -20, lng: -44, endereco: null, velocidade: null });
    expect(gpsDoRegistro({ dhTracking: "28/12/2026 10:00:00" })).toBe(null);
    expect(gpsDoRegistro({ lat: 0, lng: 0 })?.lat).toBe(0);
  });
});

import { escolherPeloFinal, finalDoId } from "@/lib/teste-instalacao";

describe("ID pelo final do número", () => {
  const linhas = [{ equipamento: "202608-00190-0065110" }, { equipamento: "202411-00045-0000559" }, { equipamento: "865209072065110" }];
  test("aceita 6 ou mais dígitos, só números", () => {
    expect(finalDoId("065110")).toBe("065110");
    expect(finalDoId("0065110")).toBe("0065110");
    expect(finalDoId("65110")).toBe(null);
    expect(finalDoId("CG065110")).toBe(null);
  });
  test("acha o J-R12 pelo final e ignora ID sem traço", () => {
    expect(escolherPeloFinal(linhas, "065110")).toEqual({ achado: linhas[0], repetido: false });
    expect(escolherPeloFinal(linhas, "999999")).toEqual({ achado: null, repetido: false });
  });
  test("final repetido não escolhe", () => {
    expect(escolherPeloFinal([...linhas, { equipamento: "202609-00200-0065110" }], "065110")).toEqual({ achado: null, repetido: true });
  });
});

import { comEsquemaDoToken } from "@/lib/systemsat";

describe("formato do token da Systemsat", () => {
  const servidor = (aceita: (a: string) => boolean, vistos: string[]) => async (a: string) => { vistos.push(a); return { status: aceita(a) ? 200 : 403 }; };
  test("403 com Bearer tenta o token puro e guarda o que funcionou", async () => {
    const vistos: string[] = [];
    const r = await comEsquemaDoToken("tok", "Bearer", servidor((a) => a === "tok", vistos));
    expect(r).toEqual({ resposta: { status: 200 }, esquema: "puro" });
    expect(vistos).toEqual(["Bearer tok", "tok"]);
  });
  test("funcionando não repete; negado nos dois mantém o formato", async () => {
    const vistos: string[] = [];
    expect((await comEsquemaDoToken("tok", "Bearer", servidor(() => true, vistos))).esquema).toBe("Bearer");
    expect(vistos).toHaveLength(1);
    expect(await comEsquemaDoToken("tok", "Bearer", servidor(() => false, []))).toEqual({ resposta: { status: 403 }, esquema: "Bearer" });
  });
});
