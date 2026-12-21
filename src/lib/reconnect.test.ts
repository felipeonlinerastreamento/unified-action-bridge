import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  detectHeaderRow, buildRowsFromMatrix, autoDetect, parseDaysOffline, getCriticality, normalizeClientKey,
  planImport, buildNotificationMessage, placaEntraNoEnvio, type VehicleRow,
  chaveEmpresa, vincularCarteira, riscoPorCarteira, metricasReconnect,
  extrairPlaca, chavePlaca, detectarModelo, normalizarLinhas, MAPEAMENTO_PADRAO, enviadosNaSessao,
  plataformaDoArquivo, juntarPlataformas, diasDaCelula, ehColunaDeData, agendaEmLotes, ritmoValido, resumoFila, RITMO_PADRAO,
} from "./reconnect";

const NOW = new Date("2026-11-21T15:00:00Z"); // 21/11 12:00 em São Paulo
let seq = 0;
const id = () => `id-${++seq}`;
const V = (p: Partial<VehicleRow>): VehicleRow => ({
  id: id(), plate: "AAA-0000", last_communication: null, days_offline: 5, client_name: "Cliente", client_id: "c1", observation: "",
  incidences: 1, notifications: 0, battery_voltage: "", imported_at: NOW.toISOString(), was_recovered: false, recovery_count: 0,
  status: "", import_date: "2026-11-21", ...p,
});

describe("planilha", () => {
  it("acha o cabeçalho depois de títulos decorativos e monta as linhas", () => {
    const m = [["Relatório de unidades"], ["Gerado em 21/11"], ["Placa", "Cliente", "Tempo desatualizado", "Tensão"], ["ABC1D23", "Raja", "15 dias", "12,4"], ["", "", "", ""]];
    assert.equal(detectHeaderRow(m), 2);
    const rows = buildRowsFromMatrix(m);
    assert.equal(rows.length, 1);
    assert.deepEqual(autoDetect(Object.keys(rows[0])), { plate: "Placa", client: "Cliente", lastCommunication: "Tempo desatualizado", batteryVoltage: "Tensão" });
  });
  it("dias sem comunicação em vários formatos", () => {
    assert.equal(parseDaysOffline("15 dias", NOW), 15);
    assert.equal(parseDaysOffline("7", NOW), 7);
    assert.equal(parseDaysOffline("11/11/2026 10:00", NOW), 10);
    assert.equal(parseDaysOffline("", NOW), 0);
  });
  it("criticidade e chave de cliente", () => {
    assert.equal(getCriticality(10), "green");
    assert.equal(getCriticality(11), "yellow");
    assert.equal(getCriticality(30), "orange");
    assert.equal(getCriticality(31), "red");
    assert.equal(normalizeClientKey("  Raja   Aluguél "), "raja aluguel");
  });
});

describe("planImport", () => {
  const mapping = { plate: "Placa", client: "Cliente", lastCommunication: "Dias", batteryVoltage: "" };
  it("primeira importação do dia: recuperados, sessão anterior sai, contatos preservados, observação herdada", () => {
    const ontem = [V({ plate: "AAA-1111", import_date: "2026-11-20", observation: "ligar", notifications: 2 }), V({ plate: "BBB-2222", import_date: "2026-11-20", days_offline: 40 })];
    const plan = planImport({
      rows: [{ Placa: "aaa 1111", Cliente: "Raja", Dias: "12 dias" }, { Placa: "CCC3333", Cliente: "Novo Cliente", Dias: "3" }, { Placa: "", Cliente: "X", Dias: "1" }],
      mapping, vehicles: ontem,
      clients: [{ id: "c1", name: "Raja", emails: ["a@b.com"], phones: ["31999"], vehicle_count: 2 }],
      recoveredPlates: new Map([["CCC3333", 1]]), annotations: new Map(), now: NOW, newId: id,
    });
    assert.equal(plan.isFirstImportOfDay, true);
    assert.equal(plan.newVehicles, 2);
    assert.equal(plan.skipped.length, 1);
    assert.deepEqual(plan.recovered.map((r) => r.plate), ["BBB-2222"]);
    assert.equal(plan.previousSessionIdsToRemove.length, 2);
    const aaa = plan.vehiclesToUpsert.find((v) => v.plate === "AAA-1111")!;
    assert.equal(aaa.observation, "ligar");
    assert.equal(aaa.notifications, 2);
    assert.equal(aaa.client_id, "c1");
    const ccc = plan.vehiclesToUpsert.find((v) => v.plate === "CCC3333")!;
    assert.equal(ccc.was_recovered, true);
    assert.equal(plan.newClients.length, 1);
    assert.equal(plan.newClients[0].name, "Novo Cliente");
  });
  it("segunda importação no mesmo dia soma incidência e não gera recuperados", () => {
    const hoje = [V({ plate: "AAA-1111", import_date: "2026-11-21", incidences: 1 })];
    const plan = planImport({
      rows: [{ Placa: "AAA-1111", Cliente: "Cliente", Dias: "13" }], mapping, vehicles: hoje,
      clients: [{ id: "c1", name: "Cliente", emails: [], phones: [], vehicle_count: 1 }], recoveredPlates: new Map(), annotations: new Map(), now: NOW,
    });
    assert.equal(plan.isFirstImportOfDay, false);
    assert.equal(plan.updatedVehicles, 1);
    assert.equal(plan.vehiclesToUpsert[0].incidences, 2);
    assert.equal(plan.recovered.length, 0);
  });
  it("filtro de comunicação recente descarta", () => {
    const plan = planImport({ rows: [{ Placa: "AAA1", Cliente: "C", Dias: "1" }], mapping, discard: { enabled: true, maxDays: 2 }, vehicles: [], clients: [], recoveredPlates: new Map(), annotations: new Map(), now: NOW });
    assert.equal(plan.newVehicles, 0);
    assert.match(plan.skipped[0].reason, /Descartado/);
  });
});

describe("mensagem", () => {
  it("troca {cliente} e põe as placas no fim", () => {
    assert.equal(buildNotificationMessage("Olá {cliente}, {placas}", "Raja", ["A-1", "B-2"]), "Olá Raja,\n\nPlacas sem comunicação:\n• A-1\n• B-2");
  });
});

describe("resultados e risco", () => {
  it("chaveEmpresa ignora sufixos e pontuação", () => {
    assert.equal(chaveEmpresa("Transportes Silva LTDA."), chaveEmpresa("TRANSPORTES SILVA - ME"));
    assert.equal(chaveEmpresa("Açaí & Cia S/A"), "acai");
  });
  it("vincularCarteira usa o CNPJ da empresa e depois o nome", () => {
    const v = vincularCarteira(
      [{ id: "r1", name: "Nome diferente", company_id: "e1" }, { id: "r2", name: "Logística Beta Ltda" }, { id: "r3", name: "Sem par" }],
      new Map([["e1", "11222333000144"]]),
      [{ id: "c1", documento: "11222333000144", nome: "Alfa Transportes" }, { id: "c2", documento: "99", nome: "LOGISTICA BETA" }],
    );
    assert.equal(v.get("r1"), "c1");
    assert.equal(v.get("r2"), "c2");
    assert.equal(v.has("r3"), false);
  });
  it("riscoPorCarteira soma placas, pior placa e avisadas", () => {
    const r = riscoPorCarteira([
      { client_id: "r1", days_offline: 5, notifications: 0 },
      { client_id: "r1", days_offline: 40, notifications: 2 },
      { client_id: "rx", days_offline: 9, notifications: 0 },
    ], new Map([["r1", "c1"]]));
    assert.deepEqual(r.get("c1"), { rc_placas_paradas: 2, rc_dias_max: 40, rc_notificadas: 1 });
    assert.equal(r.size, 1);
  });
  it("metricasReconnect: recuperados após aviso, taxa de retorno e receita", () => {
    const m = metricasReconnect({
      de: "2026-11-01", ate: "2026-11-30",
      recovered: [
        { plate: "AAA1", client_id: "r1", client_name: "A", last_days_offline: 12, recovered_at: "2026-11-10T15:00:00Z" },
        { plate: "BBB2", client_id: "r2", client_name: "B", last_days_offline: 4, recovered_at: "2026-11-12T15:00:00Z" },
        { plate: "OLD9", client_id: "r2", client_name: "B", last_days_offline: 4, recovered_at: "2026-10-12T15:00:00Z" },
      ],
      notifications: [
        { client_id: "r1", sent_at: "2026-11-06T15:00:00Z", plates: ["AAA1"] },
        { client_id: "r3", sent_at: "2026-11-08T15:00:00Z", plates: ["CCC3"] },
      ],
      atuais: [
        { plate: "CCC3", client_id: "r3", client_name: "C", days_offline: 35, notifications: 1 },
        { plate: "DDD4", client_id: "r1", client_name: "A", days_offline: 3, notifications: 0 },
      ],
      receitaPorCliente: new Map([["r1", 1000], ["r3", 500]]),
    });
    assert.equal(m.recuperados, 2);
    assert.equal(m.recuperadosAposAviso, 1);
    assert.equal(m.diasMedioAvisoAteVoltar, 4);
    assert.equal(m.placasAvisadas, 2);
    assert.equal(m.taxaRetornoAviso, 50);
    assert.equal(m.notificadasSemRetorno, 1);
    assert.equal(m.clientesQueMaisDemoram[0].clientId, "r3");
    assert.equal(m.receita?.emRisco, 1500);
    assert.equal(m.receita?.emRisco31, 500);
    assert.equal(m.receita?.recuperada, 1000);
    assert.deepEqual(m.semanas.map((s) => s.semana), ["2026-11-09"]);
  });
});

describe("várias planilhas de sistemas diferentes", () => {
  it("extrai a placa de textos dos relatórios", () => {
    assert.equal(extrairPlaca("FIAT/STRADA TCA-8A29"), "TCA8A29");
    assert.equal(extrairPlaca("MPOLO/VOLARE V10L   TZT1G65"), "TZT1G65");
    assert.equal(extrairPlaca("CMF4102 ESCAVADEIRA"), "CMF4102");
    assert.equal(extrairPlaca("RUI3D01   -  CM-045"), "RUI3D01");
    assert.equal(extrairPlaca("GOL OWL-4065"), "OWL4065");
    assert.equal(extrairPlaca("ONLINE-0181"), "ONLINE-0181");
    assert.equal(extrairPlaca("TAG -0158"), "TAG-0158");
    assert.equal(extrairPlaca("-"), "");
    assert.equal(chavePlaca("TCA-8A29"), chavePlaca("tca8a29"));
  });

  it("reconhece os 4 modelos pelo cabeçalho", () => {
    assert.equal(detectarModelo(["IMEI", "Modelo", "Cliente", "Prefixo", "Identificador", "Chip", "Último Heartbeat", "Situação", "Status"]).mapping.plate, "Identificador");
    const u = detectarModelo(["Unidade rastreada", "Cliente", "Data da atualização", "Tempo desatualizado"]);
    assert.equal(u.mapping.lastCommunication, "Data da atualização");
    const v = detectarModelo(["Plate Number", "Device Number", "Status", "Fleet Name", "Last Time On Line"]);
    assert.deepEqual([v.mapping.plate, v.mapping.client, v.mapping.lastCommunication], ["Plate Number", "Fleet Name", "Last Time On Line"]);
    const g = detectarModelo(["Sts. GPS", "Serial", "Frota", "Placa", "Cliente", "Data/Hora", "Atraso"]);
    assert.deepEqual([g.mapping.plate, g.mapping.lastCommunication], ["Placa", "Data/Hora"]);
  });

  it("junta planilhas, data em branco vira 'Sem comunicação' (sem descartar) e inativo é pulado", () => {
    const now = new Date("2026-11-25T12:00:00-03:00");
    const a = normalizarLinhas(
      [{ "Unidade rastreada": "FIAT/STRADA TCA-8A29", Cliente: "Lok", "Data da atualização": "" },
       { "Unidade rastreada": "GOL OWL-4065", Cliente: "Sicoob", "Data da atualização": "01/11/2026 10:00" }],
      detectarModelo(["Unidade rastreada", "Cliente", "Data da atualização"]), "unidades.xlsx");
    const b = normalizarLinhas(
      [{ IMEI: "1", Cliente: "Lok", Identificador: "TCA8A29", "Último Heartbeat": "25/11/2026 09:00:00", Situação: "Ativo" },
       { IMEI: "2", Cliente: "X", Identificador: "ABC1D23", "Último Heartbeat": "-", Situação: "Inativo" }],
      detectarModelo(["IMEI", "Cliente", "Identificador", "Último Heartbeat", "Situação"]), "equip.xlsx", 3);
    const plan = planImport({
      rows: [...a, ...b], mapping: MAPEAMENTO_PADRAO, discard: { enabled: true, maxDays: 2 },
      vehicles: [], clients: [], recoveredPlates: new Map(), annotations: new Map(), now, newId: (() => { let i = 0; return () => `id${++i}`; })(),
    });
    const porPlaca = Object.fromEntries(plan.vehiclesToUpsert.map((v) => [v.plate, v.status]));
    assert.equal(porPlaca["TCA8A29"], "Sem comunicação");
    assert.match(porPlaca["OWL4065"], /dia\(s\) sem comunicação/);
    assert.equal(plan.warnings.filter((w) => w.severity === "error").length, 0);
    assert.ok(plan.skipped.some((s) => /inativo/.test(s.reason) && /equip\.xlsx/.test(s.reason)));
  });
});

describe("placaEntraNoEnvio", () => {
  it("sem comunicação entra com filtro ligado mesmo com faixa desmarcada", () => {
    assert.equal(placaEntraNoEnvio({ days_offline: 0, status: "Sem comunicação" }, ["red"], true), true);
  });
  it("sem comunicação fica fora com filtro desligado e faixa desmarcada", () => {
    assert.equal(placaEntraNoEnvio({ days_offline: 0, status: "Sem comunicação" }, ["red"], false), false);
  });
  it("placa comum segue a faixa", () => {
    assert.equal(placaEntraNoEnvio({ days_offline: 40, status: "Offline" }, ["red"], true), true);
    assert.equal(placaEntraNoEnvio({ days_offline: 5, status: "Offline" }, ["red"], true), false);
  });
});

describe("envio em massa: quem já recebeu", () => {
  it("conta só envios com sucesso a partir do dia da importação (horário de SP)", () => {
    const m = enviadosNaSessao([
      { client_id: "c1", sent_at: "2026-12-21T13:00:00Z", status: "success", plates: ["ABC1D23 - modelo X"] },
      { client_id: "c1", sent_at: "2026-12-21T16:00:00Z", status: "partial", plates: ["XYZ9A87"] },
      { client_id: "c2", sent_at: "2026-12-21T14:00:00Z", status: "error", plates: ["DEF4G56"] },
      { client_id: "c3", sent_at: "2026-12-21T02:30:00Z", status: "success", plates: ["GHI7J89"] }, // 20/12 23:30 em SP
      { client_id: "c4", sent_at: "2026-12-21T12:00:00Z", status: "resolvido", plates: [] },
    ], "2026-12-21");
    assert.deepEqual([...m.keys()].sort(), ["c1", "c4"]);
    assert.equal(m.get("c1")!.em, "2026-12-21T16:00:00Z");
    assert.deepEqual(m.get("c1")!.placas.sort(), ["ABC1D23", "XYZ9A87"]);
  });
  it("sem importação não marca ninguém", () => {
    assert.equal(enviadosNaSessao([{ client_id: "c1", sent_at: "2026-12-21T13:00:00Z", status: "success" }], "").size, 0);
  });
});

describe("plataforma de origem da placa", () => {
  it("reconhece a plataforma pelo nome do arquivo", () => {
    assert.equal(plataformaDoArquivo("YUV.xlsx"), "YUV");
    assert.equal(plataformaDoArquivo("SSX (2).xlsx"), "Systemsat");
    assert.equal(plataformaDoArquivo("Movias.xlsx"), "Movias");
    assert.equal(plataformaDoArquivo("relatorio_movias_21-12.xlsx"), "Movias");
    assert.equal(plataformaDoArquivo("Vehicle List (2).xlsx"), "");
    assert.equal(plataformaDoArquivo("grid_veiculos (51).xlsx"), "");
  });
  it("junta sem repetir", () => {
    assert.equal(juntarPlataformas("YUV", "yuv", null, ""), "YUV");
    assert.equal(juntarPlataformas("YUV", "Movias"), "YUV / Movias");
    assert.equal(juntarPlataformas("YUV / Movias", "Movias"), "YUV / Movias");
    assert.equal(juntarPlataformas(undefined, ""), "");
  });
  it("grava a plataforma da planilha na placa e une quando a placa vem em dois sistemas no mesmo dia", () => {
    const now = new Date("2026-12-21T12:00:00-03:00");
    const modelo = detectarModelo(["Placa", "Cliente", "Data/Hora", "Serial"]);
    const yuv = normalizarLinhas([
      { Placa: "TCA8A29", Cliente: "Lok", "Data/Hora": "", Serial: "1" },
      { Placa: "OWL4065", Cliente: "Lok", "Data/Hora": "", Serial: "2" },
    ], modelo, "YUV.xlsx", 2, "YUV");
    const movias = normalizarLinhas([{ Placa: "OWL-4065", Cliente: "Lok", "Data/Hora": "", Serial: "3" }], modelo, "Movias.xlsx", 2, "Movias");
    const semPlataforma = normalizarLinhas([{ Placa: "ABC1D23", Cliente: "Lok", "Data/Hora": "", Serial: "4" }], modelo, "x.xlsx");
    const plan = planImport({
      rows: [...yuv, ...movias, ...semPlataforma], mapping: MAPEAMENTO_PADRAO, vehicles: [], clients: [],
      recoveredPlates: new Map(), annotations: new Map(), now, newId: (() => { let i = 0; return () => `p${++i}`; })(),
    });
    const por = Object.fromEntries(plan.vehiclesToUpsert.map((v) => [v.plate, v.platform]));
    assert.equal(por["TCA8A29"], "YUV");
    assert.equal(por["OWL4065"], "YUV / Movias");
    assert.equal(por["ABC1D23"], null);
  });
});

describe("reimportação no mesmo dia", () => {
  it("quem já recebeu continua como enviado e a placa ganha a plataforma", () => {
    const now = new Date("2026-12-21T13:50:00-03:00");
    const modelo = detectarModelo(["Placa", "Cliente", "Data/Hora", "Serial"]);
    const novoId = (() => { let i = 0; return () => `r${++i}`; })();
    // 1ª importação do dia, sem plataforma (como a de hoje).
    const primeira = planImport({
      rows: normalizarLinhas([{ Placa: "TCA8A29", Cliente: "7Mob", "Data/Hora": "", Serial: "1" }], modelo, "YUV.xlsx"),
      mapping: MAPEAMENTO_PADRAO, vehicles: [], clients: [], recoveredPlates: new Map(), annotations: new Map(), now, newId: novoId,
    });
    const clientes = primeira.newClients;
    const antes = primeira.vehiclesToUpsert;
    // Envio às 13:51 para o cliente.
    const logs = [{ client_id: antes[0].client_id, sent_at: "2026-12-21T16:51:00Z", status: "success", plates: ["TCA8A29"] }];
    assert.ok(enviadosNaSessao(logs, antes[0].import_date).has(antes[0].client_id));
    // Reimporta o mesmo arquivo às 15:00, agora com a plataforma.
    const depois = planImport({
      rows: normalizarLinhas([{ Placa: "TCA8A29", Cliente: "7Mob", "Data/Hora": "", Serial: "1" }], modelo, "YUV.xlsx", 2, "YUV"),
      mapping: MAPEAMENTO_PADRAO, vehicles: antes, clients: clientes, recoveredPlates: new Map(), annotations: new Map(),
      now: new Date("2026-12-21T15:00:00-03:00"), newId: novoId,
    });
    assert.equal(depois.isFirstImportOfDay, false);
    assert.equal(depois.previousSessionIdsToRemove.length, 0);
    assert.equal(depois.newClients.length, 0);
    const v = depois.vehiclesToUpsert[0];
    assert.equal(v.id, antes[0].id);
    assert.equal(v.client_id, antes[0].client_id);
    assert.equal(v.platform, "YUV");
    assert.ok(enviadosNaSessao(logs, v.import_date).has(v.client_id));
  });
});

describe("data de comunicação da planilha (YUV e outras)", () => {
  const now = new Date("2026-12-21T14:40:00-03:00");
  it("lê datas, dias e tempo relativo; vazio ou ilegível é null", () => {
    assert.equal(diasDaCelula("2026-12-21 14:02:22", now), 0);
    assert.equal(diasDaCelula("2026-12-16 10:00:00", now), 5);
    assert.equal(diasDaCelula("16/12/2026 10:00", now), 5);
    assert.equal(diasDaCelula("há 38 minutos", now), 0);
    assert.equal(diasDaCelula("3 horas", now), 0);
    assert.equal(diasDaCelula("2d 4h", now), 2);
    assert.equal(diasDaCelula("ontem", now), 1);
    assert.equal(diasDaCelula("54:12", now), 2);
    assert.equal(diasDaCelula("12 dias", now), 12);
    assert.equal(diasDaCelula(new Date("2026-12-11T10:00:00-03:00"), now), 10);
    assert.equal(diasDaCelula("", now), null);
    assert.equal(diasDaCelula("-", now), null);
    assert.equal(diasDaCelula("sem sinal", now), null);
  });
  it("reconhece colunas de data", () => {
    assert.ok(ehColunaDeData("Último GPS"));
    assert.ok(ehColunaDeData("Último Heartbeat"));
    assert.ok(ehColunaDeData("Dias"));
    assert.ok(!ehColunaDeData("Data de instalação"));
    assert.ok(!ehColunaDeData("Cliente"));
  });
  it("coluna escolhida vazia usa outra coluna de data da linha; ilegível não é descartado", () => {
    const headers = ["Placa", "Cliente", "Último Heartbeat", "Último GPS", "Dias"];
    const modelo = { nome: "x", mapping: { plate: "Placa", client: "Cliente", lastCommunication: "Último Heartbeat", batteryVoltage: "" } };
    void headers;
    const rows = normalizarLinhas([
      { Placa: "AAA1A11", Cliente: "Raja", "Último Heartbeat": "", "Último GPS": "2026-12-10 08:00:00", Dias: "" },
      { Placa: "BBB2B22", Cliente: "Raja", "Último Heartbeat": "", "Último GPS": "", Dias: "" },
      { Placa: "CCC3C33", Cliente: "Raja", "Último Heartbeat": "sem sinal", "Último GPS": "", Dias: "" },
      { Placa: "DDD4D44", Cliente: "Raja", "Último Heartbeat": "há 5 minutos", "Último GPS": "", Dias: "" },
    ], modelo, "YUV.xlsx", 2, "YUV");
    const plan = planImport({ rows, mapping: MAPEAMENTO_PADRAO, discard: { enabled: true, maxDays: 2 }, vehicles: [], clients: [], recoveredPlates: new Map(), annotations: new Map(), now });
    const por = Object.fromEntries(plan.vehiclesToUpsert.map((v) => [v.plate, v]));
    assert.equal(por["AAA1A11"].days_offline, 11);
    assert.equal(por["BBB2B22"].status, "Sem comunicação");
    assert.ok(por["CCC3C33"], "ilegível entra com aviso, não é descartado");
    assert.equal(plan.warnings.length, 1);
    assert.equal(por["DDD4D44"], undefined);
    assert.ok(plan.skipped.some((s) => s.rawPlate === "DDD4D44" && /Descartado: 0/.test(s.reason)));
  });
  it("reimportação no mesmo dia tira da lista quem voltou a comunicar na mesma plataforma", () => {
    const modelo = detectarModelo(["Placa", "Cliente", "Data/Hora", "Serial"]);
    const novoId = (() => { let i = 0; return () => `z${++i}`; })();
    const primeira = planImport({
      rows: [
        ...normalizarLinhas([{ Placa: "TCJ2G40", Cliente: "Vmi", "Data/Hora": "", Serial: "1" }, { Placa: "SJD7E38", Cliente: "Erg", "Data/Hora": "", Serial: "2" }], modelo, "YUV.xlsx", 2, "YUV"),
        ...normalizarLinhas([{ Placa: "SJD7E38", Cliente: "Erg", "Data/Hora": "", Serial: "3" }], modelo, "SSX.xlsx", 2, "Systemsat"),
      ],
      mapping: MAPEAMENTO_PADRAO, vehicles: [], clients: [], recoveredPlates: new Map(), annotations: new Map(),
      now: new Date("2026-12-21T13:50:00-03:00"), newId: novoId,
    });
    const segunda = planImport({
      rows: normalizarLinhas([
        { Placa: "TCJ2G40", Cliente: "Vmi", "Data/Hora": "2026-12-21 14:02:22", Serial: "1" },
        { Placa: "SJD7E38", Cliente: "Erg", "Data/Hora": "2026-12-21 14:40:25", Serial: "2" },
      ], modelo, "YUV.xlsx", 2, "YUV"),
      mapping: MAPEAMENTO_PADRAO, discard: { enabled: true, maxDays: 2 }, vehicles: primeira.vehiclesToUpsert, clients: primeira.newClients,
      recoveredPlates: new Map(), annotations: new Map(), now, newId: novoId,
    });
    const tcj = primeira.vehiclesToUpsert.find((v) => v.plate === "TCJ2G40")!;
    assert.deepEqual(segunda.sameDayIdsToRemove, [tcj.id]);
    assert.deepEqual(segunda.recovered.map((r) => r.plate), ["TCJ2G40"]);
    // SJD7E38 também estava parada no Systemsat: continua na lista.
    assert.equal(segunda.clientCounts.get(tcj.client_id), 0);
  });
});

describe("envio em massa em lotes", () => {
  it("corrige o ritmo digitado", () => {
    assert.deepEqual(ritmoValido({}), RITMO_PADRAO);
    assert.deepEqual(ritmoValido({ porLote: 0, loteMin: 40, loteMax: 10, msgMin: -5, msgMax: 3 }), { porLote: 1, loteMin: 40, loteMax: 40, msgMin: 0, msgMax: 3 });
  });
  it("sorteia pausa de segundos entre mensagens e de minutos entre lotes", () => {
    const inicio = new Date("2026-12-21T15:00:00-03:00");
    const ag = agendaEmLotes(7, { porLote: 3, loteMin: 30, loteMax: 40, msgMin: 10, msgMax: 20 }, inicio, () => 0.5);
    const seg = ag.map((a) => (a.em.getTime() - inicio.getTime()) / 1000);
    assert.deepEqual(seg, [0, 15, 30, 30 + 35 * 60, 45 + 35 * 60, 60 + 35 * 60, 60 + 70 * 60]);
    assert.deepEqual(ag.map((a) => a.grupo), [1, 1, 1, 2, 2, 2, 3]);
    const min = agendaEmLotes(4, { porLote: 2, loteMin: 30, loteMax: 40, msgMin: 10, msgMax: 20 }, inicio, () => 0);
    assert.equal((min[2].em.getTime() - min[1].em.getTime()) / 60000, 30);
  });
  it("resume o andamento", () => {
    const r = resumoFila([
      { situacao: "enviado", agendado_para: "2026-12-21T18:00:00Z", grupo: 1 },
      { situacao: "erro", agendado_para: "2026-12-21T18:00:20Z", grupo: 1 },
      { situacao: "pendente", agendado_para: "2026-12-21T18:35:00Z", grupo: 2 },
      { situacao: "pendente", agendado_para: "2026-12-21T18:35:30Z", grupo: 2 },
    ]);
    assert.equal(r.enviados, 1); assert.equal(r.erros, 1); assert.equal(r.pendentes, 2);
    assert.equal(r.proximo, "2026-12-21T18:35:00Z"); assert.equal(r.loteAtual, 2); assert.equal(r.lotes, 2);
    assert.equal(r.terminaEm, "2026-12-21T18:35:30Z");
  });
});
