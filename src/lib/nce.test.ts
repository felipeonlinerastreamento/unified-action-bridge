import { describe, expect, test } from "bun:test";
import {
  alertasDoChip, camposDaCota, camposDoSim, chaveNoEstoque, digitoLuhn, iccidParaApi, resumoUso, textoFranquia, validarAcao, variantesIccid,
} from "./nce";

describe("ICCID da 1NCE", () => {
  test("dígito de Luhn", () => {
    expect(digitoLuhn("7992739871")).toBe(3);
    expect(digitoLuhn("8988303000123456789")).toBe(4);
  });
  test("variantes com e sem o dígito verificador", () => {
    expect(variantesIccid("8988303000123456789")).toEqual(["8988303000123456789", "89883030001234567894"]);
    expect(variantesIccid("89883030001234567894")).toEqual(["89883030001234567894", "8988303000123456789"]);
    // 20 dígitos sem Luhn válido no fim: não inventa a forma curta
    expect(variantesIccid("89883030001234567890")).toEqual(["89883030001234567890"]);
  });
  test("ICCID para a API tem 19 dígitos", () => {
    expect(iccidParaApi("8988 3030 0012 3456 7894")).toBe("8988303000123456789");
    expect(iccidParaApi("8988303000123456789")).toBe("8988303000123456789");
  });
  test("usa a linha que já existe no Estoque, em qualquer forma", () => {
    const sim = { iccid: "8988303000123456789", iccid_with_luhn: "89883030001234567894" };
    expect(chaveNoEstoque(sim, new Set(["8988303000123456789"]))).toEqual({ iccid: "8988303000123456789", novo: false });
    expect(chaveNoEstoque(sim, new Set(["89883030001234567894"]))).toEqual({ iccid: "89883030001234567894", novo: false });
    expect(chaveNoEstoque(sim, new Set())).toEqual({ iccid: "89883030001234567894", novo: true });
  });
});

describe("campos do SIM e da cota", () => {
  test("converte o SIM", () => {
    const c = camposDoSim({
      iccid: "8988303000123456789", status: "Enabled", ip_address: "100.100.100.18", imei: "0000000000000018", imei_lock: true,
      label: "ABC1D23", msisdn: "882285100000018", activation_date: "2018-03-09T07:59:09.000+0000", quota_status: { id: 1 },
    });
    expect(c).toEqual({
      nce_iccid: "8988303000123456789", nce_status: "Enabled", nce_ip: "100.100.100.18", nce_imei: "0000000000000018", nce_imei_lock: true,
      nce_label: "ABC1D23", nce_msisdn: "882285100000018", nce_ativacao: "2018-03-09T07:59:09.000Z", nce_quota_nivel: 1,
    });
    expect(camposDoSim({ iccid: "" })).toBeNull();
  });
  test("cota de dados", () => {
    expect(camposDaCota({ volume: 435.78, total_volume: 500, expiry_date: "2029-01-01T00:00:00.000Z" }))
      .toEqual({ nce_dados_restante_mb: 435.78, nce_dados_total_mb: 500, nce_validade: "2029-01-01T00:00:00.000Z" });
    expect(camposDaCota(null)).toEqual({ nce_dados_restante_mb: null, nce_dados_total_mb: null, nce_validade: null });
  });
  test("texto da franquia", () => {
    expect(textoFranquia(435.8, 500)).toBe("435,8 MB de 500 MB (87%)");
    expect(textoFranquia(null, 500)).toBe("—");
  });
  test("resumo do uso", () => {
    const r = resumoUso([
      { date: "2026-12-02T00:00:00.000Z", data: { volume: "1.5" }, sms: { volume: "2" } },
      { date: "2026-12-01T00:00:00.000Z", data: { volume: "0.25" }, sms: { volume: "0" } },
    ]);
    expect(r.dadosMb).toBe(1.75);
    expect(r.sms).toBe(2);
    expect(r.dias.map((d) => d.dia)).toEqual(["2026-12-01", "2026-12-02"]);
  });
});

describe("alertas", () => {
  const hoje = new Date("2026-12-18T12:00:00Z");
  test("franquia baixa e esgotada", () => {
    expect(alertasDoChip({ iccid: "1", nce_quota_nivel: 1, nce_dados_restante_mb: 50, nce_dados_total_mb: 500 }, hoje, 30)[0])
      .toMatchObject({ tipo: "dados_baixo", chave: "dados_baixo:500" });
    expect(alertasDoChip({ iccid: "1", nce_quota_nivel: 2, nce_dados_total_mb: 500 }, hoje, 30)[0])
      .toMatchObject({ tipo: "dados_esgotado", chave: "dados_esgotado:500" });
    expect(alertasDoChip({ iccid: "1", nce_quota_nivel: 0, nce_dados_restante_mb: 0, nce_dados_total_mb: 500 }, hoje, 30)[0].tipo).toBe("dados_esgotado");
    expect(alertasDoChip({ iccid: "1", nce_quota_nivel: 0 }, hoje, 30)).toEqual([]);
    // conta híbrida: sem indicador na lista, decide pela cota lida
    expect(alertasDoChip({ iccid: "1", nce_dados_restante_mb: 90, nce_dados_total_mb: 500 }, hoje, 30)[0].tipo).toBe("dados_baixo");
    expect(alertasDoChip({ iccid: "1", nce_dados_restante_mb: 200, nce_dados_total_mb: 500 }, hoje, 30)).toEqual([]);
  });
  test("validade dentro do prazo, vencida e longe", () => {
    expect(alertasDoChip({ iccid: "1", nce_validade: "2027-01-10T00:00:00Z" }, hoje, 30)[0])
      .toMatchObject({ tipo: "validade", chave: "validade:2027-01-09" });
    expect(alertasDoChip({ iccid: "1", nce_validade: "2026-12-01T15:00:00Z" }, hoje, 30)[0].mensagem).toContain("vencida");
    expect(alertasDoChip({ iccid: "1", nce_validade: "2028-01-10T00:00:00Z" }, hoje, 30)).toEqual([]);
  });
  test("chip desativado não avisa", () => {
    expect(alertasDoChip({ iccid: "1", nce_status: "Disabled", nce_quota_nivel: 2 }, hoje, 30)).toEqual([]);
  });
});

test("motivo obrigatório fora do reset", () => {
  expect(validarAcao("reset", "")).toBeNull();
  expect(validarAcao("desativar", "ok")).not.toBeNull();
  expect(validarAcao("recarga", "cliente pediu")).toBeNull();
});
