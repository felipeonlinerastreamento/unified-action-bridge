import { test } from "node:test";
import assert from "node:assert/strict";
import {
  corpoAnthropic,
  escolherProvedor,
  INSTRUCAO_JSON,
  lerDataUri,
  limparJson,
  modeloAnthropic,
  textoDaRespostaAnthropic,
} from "./ia-anthropic";

test("escolherProvedor prefere a chave própria da Anthropic e cai no Lovable só sem ela", () => {
  assert.equal(escolherProvedor({ ANTHROPIC_API_KEY: "k", LOVABLE_API_KEY: "l" }), "anthropic");
  assert.equal(escolherProvedor({ ANTHROPIC_API_KEY: "  ", LOVABLE_API_KEY: "l" }), "lovable");
  assert.equal(escolherProvedor({}), null);
});

test("modeloAnthropic usa o modelo do ambiente quando informado", () => {
  assert.equal(modeloAnthropic("forte", { IA_MODELO_FORTE: "claude-x" }), "claude-x");
  assert.match(modeloAnthropic("rapido", {}), /^claude-/);
});

test("corpoAnthropic leva system para o campo próprio, junta roles iguais e começa pelo usuário", () => {
  const c: any = corpoAnthropic(
    {
      nivel: "rapido",
      json: true,
      mensagens: [
        { role: "system", content: "Regra A" },
        { role: "assistant", content: "Olá" },
        { role: "user", content: "oi" },
        { role: "user", content: "" },
        { role: "user", content: "tudo bem?" },
      ],
    },
    "m",
  );
  assert.equal(c.model, "m");
  assert.equal(c.system, `Regra A\n\n${INSTRUCAO_JSON}`);
  assert.equal(c.messages[0].role, "user");
  assert.equal(c.messages[1].role, "assistant");
  assert.equal(c.messages[2].role, "user");
  assert.deepEqual(c.messages[2].content.map((p: any) => p.text), ["oi", "tudo bem?"]);
  assert.equal(c.temperature, undefined);
});

test("corpoAnthropic converte imagem e PDF em data URI", () => {
  const c: any = corpoAnthropic(
    {
      nivel: "rapido",
      mensagens: [
        {
          role: "user",
          content: [
            { type: "text", text: "Arquivo" },
            { type: "image_url", image_url: { url: "data:image/jpg;base64,AAA" } },
            { type: "image_url", image_url: { url: "data:application/pdf;base64,BBB" } },
            { type: "image_url", image_url: { url: "data:application/zip;base64,CCC" } },
          ],
        },
      ],
    },
    "m",
  );
  const [t, img, pdf, zip] = c.messages[0].content;
  assert.equal(t.text, "Arquivo");
  assert.deepEqual(img.source, { type: "base64", media_type: "image/jpeg", data: "AAA" });
  assert.equal(pdf.type, "document");
  assert.equal(pdf.source.media_type, "application/pdf");
  assert.equal(zip.type, "text");
});

test("lerDataUri e textoDaRespostaAnthropic", () => {
  assert.deepEqual(lerDataUri("data:image/png;base64,xyz"), { mime: "image/png", dados: "xyz" });
  assert.equal(lerDataUri("https://x/y.png"), null);
  assert.equal(
    textoDaRespostaAnthropic({ content: [{ type: "thinking", thinking: "..." }, { type: "text", text: "a" }, { type: "text", text: "b" }] }),
    "ab",
  );
  assert.equal(textoDaRespostaAnthropic({}), "");
});

test("limparJson tira cercas e texto em volta", () => {
  assert.equal(limparJson('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(limparJson('Segue: {"a":{"b":2}} ok'), '{"a":{"b":2}}');
  assert.equal(limparJson("nada"), "nada");
});

import { expect as _e, test as _t } from "bun:test";
import { motivoErroIa } from "./ia-anthropic";
_t("motivoErroIa explica o erro da Anthropic", () => {
  _e(motivoErroIa(400, JSON.stringify({ error: { message: "Your credit balance is too low to access the Anthropic API." } }))).toMatch(/Créditos da IA esgotados/);
  _e(motivoErroIa(401, "{}")).toMatch(/Chave da IA inválida/);
  _e(motivoErroIa(529, JSON.stringify({ error: { message: "Overloaded" } }))).toMatch(/sobrecarregada/);
  _e(motivoErroIa(404, JSON.stringify({ error: { message: "model: claude-x not found" } }))).toMatch(/Modelo de IA/);
  _e(motivoErroIa(500, "oops")).toBe("Erro no serviço de IA (500).");
});
