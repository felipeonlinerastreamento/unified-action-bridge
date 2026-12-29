import { describe, expect, test } from "bun:test";
import { canaisForaDaOnline, condicaoSoOnline, ehDaOnline, soOnline } from "./relatorio-online";

const canais = [
  { id: "online", empresa: null },
  { id: "online-2", empresa: "  " },
  { id: "online-3", empresa: "Online Rastreamento" },
  { id: "si", empresa: "Seu Instalador" },
];

describe("relatórios só da Online", () => {
  test("só o canal de outra empresa fica fora", () => {
    expect(canaisForaDaOnline(canais)).toEqual(["si"]);
    expect(canaisForaDaOnline(null)).toEqual([]);
  });

  test("registro sem canal continua contando", () => {
    expect(ehDaOnline(null, ["si"])).toBe(true);
    expect(ehDaOnline("online", ["si"])).toBe(true);
    expect(ehDaOnline("si", ["si"])).toBe(false);
    expect(condicaoSoOnline(["si"])).toBe("channel_id.is.null,channel_id.not.in.(si)");
  });

  test("sem canal de outra empresa a consulta não muda", () => {
    const q = { or: () => { throw new Error("não devia filtrar"); } };
    expect(soOnline(q, [])).toBe(q);
  });

  test("com canal de outra empresa, acrescenta a condição à consulta", () => {
    const pedidos: string[] = [];
    const q = { or(c: string) { pedidos.push(c); return this; } };
    soOnline(q, ["si"]);
    expect(pedidos).toEqual(["channel_id.is.null,channel_id.not.in.(si)"]);
  });
});
