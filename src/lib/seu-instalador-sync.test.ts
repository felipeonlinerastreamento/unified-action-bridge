import { describe, expect, test } from "bun:test";
import { chaveConfere, telefonesEquivalentes } from "./seu-instalador-sync";

describe("telefones equivalentes", () => {
  test("com e sem 9º dígito e DDI", () => {
    expect(telefonesEquivalentes("5531994730315").sort()).toEqual(["553194730315", "5531994730315"].sort());
    expect(telefonesEquivalentes("31994730315")).toContain("5531994730315");
    expect(telefonesEquivalentes("553194730315")).toContain("5531994730315");
  });
});

describe("chave", () => {
  test("confere só igual e não vazia", () => {
    expect(chaveConfere("abc", "abc")).toBe(true);
    expect(chaveConfere("abd", "abc")).toBe(false);
    expect(chaveConfere("", undefined)).toBe(false);
  });
});
