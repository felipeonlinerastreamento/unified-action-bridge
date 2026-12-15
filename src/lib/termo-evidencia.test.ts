import { describe, expect, test } from "bun:test";
import { cpfFormatado, descreverNavegador, limparEvidencia, nomeArquivoRelatorio, secoesRelatorio, telefoneFormatado } from "./termo-evidencia";

const UA_ANDROID = "Mozilla/5.0 (Linux; Android 13; SM-A546E Build/TP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const UA_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1";

describe("termo-evidencia", () => {
  test("lê sistema, aparelho e navegador", () => {
    expect(descreverNavegador(UA_ANDROID)).toEqual({ sistema: "Android 13", navegador: "Chrome 120", aparelho: "SM-A546E" });
    expect(descreverNavegador(UA_IOS)).toEqual({ sistema: "iOS 17.2", navegador: "Safari 17", aparelho: "iPhone" });
    expect(descreverNavegador("Mozilla/5.0 (Linux; Android 10; K) Chrome/120").aparelho).toBeUndefined();
  });
  test("limpa o que veio do navegador", () => {
    const e = limparEvidencia({
      dispositivo: { userAgent: "x".repeat(500), idDispositivo: "nao-hash", modelo: "SM-A546E", mobile: true },
      localizacao: { status: "ok", lat: -19.9, lng: -43.9, precisao: 12.7 },
    });
    expect(e.dispositivo?.userAgent).toHaveLength(300);
    expect(e.dispositivo?.idDispositivo).toBeUndefined();
    expect(e.localizacao).toEqual({ status: "ok", lat: -19.9, lng: -43.9, precisao: 13, em: undefined });
    expect(limparEvidencia({ localizacao: { status: "ok", lat: 200, lng: 0 } }).localizacao).toBeUndefined();
    expect(limparEvidencia({ localizacao: { status: "negada" } }).localizacao).toEqual({ status: "negada" });
    expect(limparEvidencia(null).localizacao).toBeUndefined();
  });
  test("formata CPF e telefone", () => {
    expect(cpfFormatado("12345678909")).toBe("123.456.789-09");
    expect(telefoneFormatado("5531994730315")).toBe("+55 (31) 99473-0315");
    expect(telefoneFormatado("")).toBe("-");
  });
  test("monta as seções com o aceite, aparelho e localização", () => {
    const s = secoesRelatorio({
      empresa: "Online", protocolo: 123, termoNumero: "123-1", servico: "Instalação", status: "aceito",
      respondenteCpf: "12345678909", respondidoEm: "2026-12-09T18:00:00Z", ip: "1.2.3.4",
      dispositivo: { userAgent: UA_ANDROID, idDispositivo: "a".repeat(64) },
      localizacao: { status: "ok", lat: -19.9, lng: -43.9, precisao: 10 },
      conversaTelefone: "5531994730315", conversaContato: "Felipe",
      hashTermo: "abc", geradoEm: "2026-12-09T18:01:00Z",
    });
    const tudo = Object.fromEntries(s.flatMap((x) => x.linhas));
    expect(tudo["Resultado"]).toBe("ACEITO");
    expect(tudo["CPF"]).toBe("123.456.789-09");
    expect(tudo["Aparelho"]).toBe("SM-A546E");
    expect(tudo["Sistema"]).toBe("Android 13");
    expect(tudo["Mapa"]).toContain("-19.900000,-43.900000");
    expect(tudo["Contato da conversa (WhatsApp)"]).toBe("Felipe · +55 (31) 99473-0315");
    expect(s.find((x) => x.titulo === "Aceite")).toBeTruthy();
  });
  test("recusa sem localização registrada", () => {
    const s = secoesRelatorio({ empresa: "O", protocolo: null, termoNumero: "1", servico: "S", status: "recusado", observacao: "caro", hashTermo: "h", geradoEm: "2026-12-09T18:01:00Z" });
    const tudo = Object.fromEntries(s.flatMap((x) => x.linhas));
    expect(tudo["Resultado"]).toBe("RECUSADO");
    expect(tudo["Motivo"]).toBe("caro");
    expect(tudo["Localização"]).toContain("Não registrada");
    expect(nomeArquivoRelatorio(5, "5-1", "recusado")).toBe("relatorio-recusa-termo-5-1-protocolo-5.pdf");
    expect(nomeArquivoRelatorio(7, "#7", "aceito")).toBe("relatorio-aceite-termo-7-protocolo-7.pdf");
  });
});
