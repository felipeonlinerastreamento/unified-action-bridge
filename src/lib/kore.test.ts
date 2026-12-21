import { describe, expect, test } from "bun:test";
import {
  alertasDoChipKore, camposDoSimKore, chaveKoreNoEstoque, dataKore, haQuantoTempo, mbDoTexto, msisdnParaApi, proximaPagina,
  rotuloStatusKore, solicitacaoDaResposta, validarAcaoKore,
} from "./kore";

const exemplo = {
  cliente: "/api/clientes/4/", id_simcard: 1234, iccid: "89555405100012345678", msisdn: "5511999999999",
  data_hlr: "29/08/2017 16:24:44", ultimo_acesso: "27/09/2017 12:08:58", rede: "TIM Brasil", consumo: "439,56 MB",
  operadora: "Tim", status: "desbloqueado", conexao: "offline", ultima_apn: "apn.br", tecnologia: "",
  bloqueio_funcional: false, bloqueio_administrativo: false, suspensao: false,
  servicos: { dados: { aprovisionado: true, consumo: "439,56 MB", consumo_bytes: 460914688, bloqueado: false } },
};

describe("chips Kore", () => {
  test("datas da API no horário de Brasília", () => {
    expect(dataKore("27/09/2017 12:08:58")).toBe("2017-09-27T15:08:58.000Z");
    expect(dataKore("08/11/2016")).toBe("2016-11-08T03:00:00.000Z");
    expect(dataKore("")).toBeNull();
    expect(dataKore("lixo")).toBeNull();
  });

  test("consumo em MB", () => {
    expect(mbDoTexto("439,56 MB")).toBe(439.56);
    expect(mbDoTexto("1,5 GB")).toBe(1536);
    expect(mbDoTexto("512 KB")).toBe(0.5);
    expect(mbDoTexto("0 Un")).toBeNull();
  });

  test("SIM Card da API vira colunas kore_*", () => {
    const c = camposDoSimKore(exemplo)!;
    expect(c.iccid).toBe("89555405100012345678");
    expect(c.kore_msisdn).toBe("5511999999999");
    expect(c.kore_conexao).toBe("offline");
    expect(c.kore_status).toBe("desbloqueado");
    expect(c.kore_consumo_mb).toBe(439.563);
    expect(c.kore_ultimo_acesso).toBe("2017-09-27T15:08:58.000Z");
    expect(c.kore_tecnologia).toBeNull();
    expect(camposDoSimKore({ ...exemplo, conexao: "nunca_conecto" })!.kore_conexao).toBe("nunca_conectou");
    expect(camposDoSimKore({ ...exemplo, iccid: "123" })).toBeNull();
  });

  test("acha o chip no Estoque com ou sem o dígito verificador", () => {
    expect(chaveKoreNoEstoque("8988303000123456789", new Set(["89883030001234567894"]))).toEqual({ iccid: "89883030001234567894", novo: false });
    expect(chaveKoreNoEstoque("89555405100012345678", new Set())).toEqual({ iccid: "89555405100012345678", novo: true });
  });

  test("MSISDN com 55 e paginação", () => {
    expect(msisdnParaApi("(11) 99999-9999")).toBe("5511999999999");
    expect(msisdnParaApi("5511999999999")).toBe("5511999999999");
    expect(proximaPagina({ pagina: 1, proxima: "/api/simcards/?pagina=2" })).toBe(2);
    expect(proximaPagina({ pagina: 3, proxima: null })).toBeNull();
  });

  test("alertas só para chip instalado", () => {
    const agora = new Date("2026-12-21T20:00:00Z");
    const base = { iccid: "1", numero: "(11) 9999-0000", kore_status: "desbloqueado", instalado: true };
    expect(alertasDoChipKore({ ...base, kore_conexao: "offline", kore_ultimo_acesso: "2026-12-20T10:00:00Z" }, agora, 24)).toHaveLength(1);
    expect(alertasDoChipKore({ ...base, kore_conexao: "offline", kore_ultimo_acesso: "2026-12-21T10:00:00Z" }, agora, 24)).toHaveLength(0);
    expect(alertasDoChipKore({ ...base, kore_conexao: "online", kore_ultimo_acesso: "2026-12-01T10:00:00Z" }, agora, 24)).toHaveLength(0);
    expect(alertasDoChipKore({ ...base, kore_conexao: "nunca_conectou" }, agora, 24)[0].tipo).toBe("nunca_conectou");
    expect(alertasDoChipKore({ ...base, kore_status: "bloqueado", kore_conexao: "offline" }, agora, 24)[0].tipo).toBe("bloqueado");
    expect(alertasDoChipKore({ ...base, instalado: false, kore_conexao: "nunca_conectou" }, agora, 24)).toHaveLength(0);
    // a chave muda com o último acesso: volta a avisar se cair de novo
    const a1 = alertasDoChipKore({ ...base, kore_conexao: "offline", kore_ultimo_acesso: "2026-12-19T10:00:00Z" }, agora, 24)[0];
    const a2 = alertasDoChipKore({ ...base, kore_conexao: "offline", kore_ultimo_acesso: "2026-12-20T10:00:00Z" }, agora, 24)[0];
    expect(a1.chave).not.toBe(a2.chave);
  });

  test("rótulos, ações e solicitação", () => {
    expect(rotuloStatusKore("desbloqueado")).toBe("Ativo");
    expect(rotuloStatusKore("desbloqueado", true)).toBe("Suspenso");
    expect(haQuantoTempo("2026-12-21T19:30:00Z", new Date("2026-12-21T20:00:00Z"))).toBe("há 30 min");
    expect(haQuantoTempo("2026-12-18T20:00:00Z", new Date("2026-12-21T20:00:00Z"))).toBe("há 3 dias");
    expect(validarAcaoKore("bloquear", "")).toMatch(/motivo/);
    expect(validarAcaoKore("bloquear", "cliente cancelou")).toBeNull();
    expect(solicitacaoDaResposta({ status: true, txt: { id_solicitacao: 1234 } })).toBe("1234");
    expect(solicitacaoDaResposta("Solicitação 98765 criada")).toBe("98765");
    expect(solicitacaoDaResposta(null)).toBeNull();
  });
});
