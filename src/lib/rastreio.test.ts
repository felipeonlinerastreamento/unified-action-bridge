import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  pegar, lerData, lerIgnicao, normalizarPosicao, listaDaResposta, tokenDaResposta, filtrarPorConsulta, maisRecente,
  veredito, textoAtraso, linhasReconnect, faixaComunicacao, resumoFrota, fotoDoDia, serieEvolucao,
  resumoTestes, normalizarPonto, resumoHistorico, linkMapa, unidadeDoTeste, type PosicaoRastreio,
} from "./rastreio";

const AGORA = new Date("2026-12-21T18:00:00Z"); // 15:00 em Brasília

const pos = (o: Partial<PosicaoRastreio>): PosicaoRastreio => ({
  plataforma: "yuv", equipamento: "", placa: "", identificador: "", cliente: "", ultimaComunicacao: null, ultimaPosicao: null,
  ignicao: null, lat: null, lng: null, endereco: null, velocidade: null, tensao: null, ativo: true, ...o,
});

describe("leitura tolerante dos campos", () => {
  it("acha o campo sem diferenciar maiúsculas, _ e -, também um nível abaixo", () => {
    assert.equal(pegar({ license_plate: "ABC1D23" }, ["LicensePlate"]), "ABC1D23");
    assert.equal(pegar({ Position: { Latitude: -19.9 } }, ["Latitude"]), -19.9);
    assert.equal(pegar({ Client: { Id: 1 }, ClientName: "X" }, ["Client", "ClientName"]), "X");
    assert.equal(pegar({ a: "" }, ["a"]), undefined);
  });

  it("lê datas ISO, sem fuso (Brasília), /Date()/, epoch e dd/mm/aaaa", () => {
    assert.equal(lerData("2026-12-21T15:00:00"), "2026-12-21T18:00:00.000Z");
    assert.equal(lerData("2026-12-21T15:00:00Z"), "2026-12-21T15:00:00.000Z");
    assert.equal(lerData("/Date(1766340000000)/"), new Date(1766340000000).toISOString());
    assert.equal(lerData(1766340000), new Date(1766340000000).toISOString());
    assert.equal(lerData("21/12/2026 15:00"), "2026-12-21T18:00:00.000Z");
    assert.equal(lerData("0001-01-01T00:00:00"), null);
    assert.equal(lerData(""), null);
    assert.equal(lerData("ontem"), null);
  });

  it("lê ignição em vários formatos", () => {
    assert.equal(lerIgnicao(true), true);
    assert.equal(lerIgnicao("ON"), true);
    assert.equal(lerIgnicao(0), false);
    assert.equal(lerIgnicao("Desligada"), false);
    assert.equal(lerIgnicao("?"), null);
  });

  it("normaliza um registro no estilo SSX", () => {
    const p = normalizarPosicao("systemsat", {
      TrackerSerialNumber: "356430071892870", LicensePlate: "QXZ-6E77", ClientName: "Casa Ferreira",
      EventDate: "2026-12-21T14:55:00", Ignition: true, Latitude: -19.9, Longitude: -43.9, Address: "Rua A, 10", Speed: 0, Voltage: 12.6,
    });
    assert.equal(p.placa, "QXZ6E77");
    assert.equal(p.equipamento, "356430071892870");
    assert.equal(p.cliente, "Casa Ferreira");
    assert.equal(p.ultimaComunicacao, "2026-12-21T17:55:00.000Z");
    assert.equal(p.ignicao, true);
    assert.equal(p.tensao, "12.6");
    assert.equal(p.ativo, true);
  });

  it("normaliza um registro no estilo YUV e marca inativo", () => {
    const p = normalizarPosicao("yuv", { deviceImei: "862798050173372", assetIdentifier: "FIAT/STRADA TCA-8A29", customerName: "Online", lastHeartbeat: "2026-12-21T11:44:22-03:00", status: "disabled" });
    assert.equal(p.placa, "TCA8A29");
    assert.equal(p.identificador, "FIAT/STRADA TCA-8A29");
    assert.equal(p.ultimaComunicacao, "2026-12-21T14:44:22.000Z");
    assert.equal(p.ativo, false);
  });

  it("acha a lista e o token dentro da resposta", () => {
    assert.deepEqual(listaDaResposta([1, 2]), [1, 2]);
    assert.deepEqual(listaDaResposta({ Result: { Items: [1] } }), [1]);
    assert.deepEqual(listaDaResposta({ data: [3], lastPage: 2 }), [3]);
    assert.deepEqual(listaDaResposta({ ok: true }), []);
    assert.equal(tokenDaResposta({ AccessToken: "abc" }), "abc");
    assert.equal(tokenDaResposta({ Result: { Token: "t1" } }), "t1");
    assert.equal(tokenDaResposta({ ok: 1 }), null);
  });
});

describe("busca e veredito do teste", () => {
  const lista = [
    pos({ placa: "QXZ6E77", identificador: "QXZ-6E77", equipamento: "356430071892870", ultimaComunicacao: "2026-12-21T17:55:00Z" }),
    pos({ placa: "QXZ6E77", equipamento: "869247060317135", plataforma: "systemsat", ultimaComunicacao: "2026-12-20T10:00:00Z" }),
    pos({ placa: "ABC1234", equipamento: "111" }),
  ];

  it("acha pela placa (com ou sem hífen) e pelo IMEI inteiro ou final", () => {
    assert.equal(filtrarPorConsulta(lista, "qxz-6e77").length, 2);
    assert.equal(filtrarPorConsulta(lista, "356430071892870").length, 1);
    assert.equal(filtrarPorConsulta(lista, "1892870").length, 1);
    assert.equal(filtrarPorConsulta(lista, "11").length, 0);
    assert.equal(maisRecente(filtrarPorConsulta(lista, "QXZ6E77"))?.equipamento, "356430071892870");
  });

  it("classifica pelo tempo desde a última comunicação", () => {
    assert.equal(veredito(pos({ ultimaComunicacao: "2026-12-21T17:55:00Z" }), AGORA).veredito, "comunicando");
    assert.equal(veredito(pos({ ultimaComunicacao: "2026-12-21T12:00:00Z" }), AGORA).veredito, "atrasado");
    assert.equal(veredito(pos({ ultimaComunicacao: "2026-12-19T12:00:00Z" }), AGORA).veredito, "sem_comunicacao");
    assert.equal(veredito(pos({}), AGORA).veredito, "nunca_comunicou");
    assert.equal(veredito(null, AGORA).veredito, "nao_encontrado");
  });

  it("escreve o atraso por extenso", () => {
    assert.equal(textoAtraso(0), "agora");
    assert.equal(textoAtraso(5), "há 5 min");
    assert.equal(textoAtraso(130), "há 2 h 10 min");
    assert.equal(textoAtraso(60), "há 1 h");
    assert.equal(textoAtraso(3 * 1440 + 5), "há 3 dias");
    assert.equal(textoAtraso(null), "sem data de comunicação");
  });

  it("só dá link de mapa com coordenada válida", () => {
    assert.equal(linkMapa({ lat: 0, lng: 0 }), null);
    assert.equal(linkMapa({ lat: null, lng: 1 }), null);
    assert.equal(linkMapa({ lat: -19.9, lng: -43.9 }), "https://www.google.com/maps?q=-19.9,-43.9");
  });
});

describe("Reconnect pela conexão", () => {
  it("leva só ativos sem comunicar há 24 h ou mais (ou sem data)", () => {
    const r = linhasReconnect([
      pos({ identificador: "AAA1A11", cliente: "C1", ultimaComunicacao: "2026-12-21T17:00:00Z" }),
      pos({ identificador: "BBB2B22", cliente: "C1", ultimaComunicacao: "2026-12-19T17:00:00Z", tensao: "11.9", equipamento: "9" }),
      pos({ identificador: "CCC3C33", cliente: "C2" }),
      pos({ identificador: "DDD4D44", cliente: "C2", ativo: false }),
    ], AGORA);
    assert.equal(r.linhas.length, 2);
    assert.deepEqual(r.linhas[0], { Placa: "BBB2B22", Cliente: "C1", "Última comunicação": "2026-12-19T17:00:00Z", Bateria: "11.9", Equipamento: "9", Situação: "Ativo" });
    assert.equal(r.linhas[1]["Última comunicação"], "");
    assert.equal(r.comunicando, 1);
    assert.equal(r.inativos, 1);
  });
});

describe("relatórios", () => {
  it("separa as faixas de comunicação", () => {
    assert.equal(faixaComunicacao("2026-12-21T17:30:00Z", AGORA), "ate_1h");
    assert.equal(faixaComunicacao("2026-12-21T00:00:00Z", AGORA), "ate_24h");
    assert.equal(faixaComunicacao("2026-12-19T18:00:00Z", AGORA), "de_1_3d");
    assert.equal(faixaComunicacao("2026-12-16T18:00:00Z", AGORA), "de_3_7d");
    assert.equal(faixaComunicacao("2026-12-01T18:00:00Z", AGORA), "mais_7d");
    assert.equal(faixaComunicacao(null, AGORA), "nunca");
  });

  it("resume a frota por cliente e plataforma, pior primeiro", () => {
    const r = resumoFrota([
      pos({ cliente: "A", ultimaComunicacao: "2026-12-21T17:30:00Z" }),
      pos({ cliente: "A", ultimaComunicacao: "2026-12-01T17:30:00Z" }),
      pos({ cliente: "B", ultimaComunicacao: "2026-12-21T17:30:00Z" }),
      pos({ cliente: "B", ativo: false }),
    ], AGORA);
    assert.equal(r.totais.total, 3);
    assert.equal(r.linhas[0].cliente, "A");
    assert.equal(r.linhas[0].semComunicar24h, 1);
    assert.equal(r.linhas[0].percentualComunicando, 50);
    assert.equal(r.linhas[1].percentualComunicando, 100);
  });

  it("tira a foto do dia por plataforma", () => {
    const f = fotoDoDia([
      pos({ plataforma: "yuv", ultimaComunicacao: "2026-12-21T17:30:00Z" }),
      pos({ plataforma: "yuv", ultimaComunicacao: "2026-12-19T17:30:00Z" }),
      pos({ plataforma: "yuv" }),
      pos({ plataforma: "systemsat" }),
    ], "yuv", AGORA);
    assert.deepEqual(f, { plataforma: "yuv", total: 3, comunicando: 1, atraso_24h: 1, atraso_72h: 0, atraso_7d: 0, nunca: 1 });
  });

  it("monta a evolução somando plataformas e recuperadas por dia", () => {
    const s = serieEvolucao(
      [
        { dia: "2026-12-20", plataforma: "yuv", total: 10, comunicando: 8, atraso_24h: 1, atraso_72h: 0, atraso_7d: 1, nunca: 0 },
        { dia: "2026-12-20", plataforma: "systemsat", total: 5, comunicando: 5, atraso_24h: 0, atraso_72h: 0, atraso_7d: 0, nunca: 0 },
        { dia: "2026-12-21", plataforma: "yuv", total: 10, comunicando: 9, atraso_24h: 0, atraso_72h: 0, atraso_7d: 0, nunca: 1 },
      ],
      [{ recovered_at: "2026-12-21T10:00:00Z" }, { recovered_at: "" }],
      (iso) => iso.slice(0, 10),
    );
    assert.deepEqual(s, [
      { dia: "2026-12-20", total: 15, semComunicar: 2, mais7d: 1, recuperadas: 0 },
      { dia: "2026-12-21", total: 10, semComunicar: 1, mais7d: 0, recuperadas: 1 },
    ]);
  });

  it("resume os testes por técnico", () => {
    const r = resumoTestes([
      { tecnico: "João", veredito: "comunicando", origem: "finalizacao", created_at: "" },
      { tecnico: "joão", veredito: "sem_comunicacao", origem: "robo", created_at: "" },
      { tecnico: null, veredito: "comunicando", origem: "robo", created_at: "" },
    ]);
    assert.equal(r.total, 3);
    assert.equal(r.taxa, 66.7);
    assert.deepEqual(r.linhas[0], { tecnico: "João", total: 2, comunicando: 1, falhas: 1, robo: 1, taxa: 50 });
    assert.equal(r.linhas[1].tecnico, "(sem identificação)");
  });

  it("resume o histórico: km, ignição, paradas e salto impossível", () => {
    const pts = [
      { PositionDate: "2026-12-21T10:00:00Z", Latitude: -19.9, Longitude: -43.9, Ignition: true, Speed: 40 },
      { PositionDate: "2026-12-21T10:10:00Z", Latitude: -19.91, Longitude: -43.9, Ignition: true, Speed: 60 },
      { PositionDate: "2026-12-21T10:20:00Z", Latitude: -19.92, Longitude: -43.9, Ignition: false, Speed: 0 },
      { PositionDate: "2026-12-21T10:21:00Z", Latitude: -15.0, Longitude: -43.9, Ignition: false, Speed: 0 },
      { sem: "coordenada" },
    ].map(normalizarPonto).filter((p): p is NonNullable<typeof p> => !!p);
    assert.equal(pts.length, 4);
    const r = resumoHistorico(pts);
    assert.equal(r.pontos, 4);
    assert.equal(r.km, 2.2);
    assert.equal(r.horasIgnicao, 0.3);
    assert.equal(r.velocidadeMaxima, 60);
    assert.equal(r.paradas, 1);
  });
});

describe("unidadeDoTeste", () => {
  const lista = [
    pos({ plataforma: "systemsat", placa: "OPR2G64", equipamento: "868695063104036", ultimaComunicacao: "2026-12-21T17:00:00Z" }),
    pos({ plataforma: "systemsat", placa: "", equipamento: "868695063109999", ultimaComunicacao: "2026-12-21T17:30:00Z" }),
  ];
  it("acha pela placa primeiro", () => {
    assert.equal(unidadeDoTeste(lista, "OPR2G64", ["202604-00135-0040003"])?.equipamento, "868695063104036");
  });
  it("sem placa na Systemsat, acha pelo IMEI do estoque e não pelo serial escrito", () => {
    assert.equal(unidadeDoTeste(lista, "ABC1D23", ["202604-00135-0040003", "868695063109999"])?.equipamento, "868695063109999");
    assert.equal(unidadeDoTeste(lista, null, ["868695063109999"])?.equipamento, "868695063109999");
  });
  it("nada bate: null", () => {
    assert.equal(unidadeDoTeste(lista, "ABC1D23", ["202604-00135-0040003"]), null);
  });
});

describe("fuso da YUV", () => {
  it("YUV manda UTC sem Z: 16:11:40 é 16:11:40 UTC (13:11 em Brasília), não 19:11", () => {
    assert.equal(lerData("2026-12-28T16:11:40", "Z"), "2026-12-28T16:11:40.000Z");
    const p = normalizarPosicao("yuv", { deviceImei: "864993060143642", lastHeartbeat: "2026-12-28T16:11:40" });
    assert.equal(p.ultimaComunicacao, "2026-12-28T16:11:40.000Z");
    assert.equal(veredito(p, new Date("2026-12-28T16:38:07Z")).minutos, 26);
  });
  it("Systemsat continua no horário de Brasília", () => {
    const p = normalizarPosicao("systemsat", { LastCommunicationDate: "2026-12-28T13:11:40" });
    assert.equal(p.ultimaComunicacao, "2026-12-28T16:11:40.000Z");
  });
});
