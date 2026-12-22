import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync, inflateSync } from "node:zlib";
import {
  assinaturaDoAnexo, contarSituacoes, evidenciaDoPdf, linhaDoAnexo, nomeDizAssinado, situacaoDoCliente, statusImportado, tipoDoAnexo,
} from "./contratos-gsystem.ts";

const inflar = (b: Uint8Array) => { try { return new Uint8Array(inflateSync(b)); } catch { return null; } };
const enc = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));
const junta = (...p: Uint8Array[]) => { const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { out.set(x, i); i += x.length; } return out; };
const stream = (dict: string, conteudo: string, comprimir = true) => {
  const corpo = comprimir ? new Uint8Array(deflateSync(Buffer.from(conteudo, "latin1"))) : enc(conteudo);
  return junta(enc(`1 0 obj\n<< ${comprimir ? "/Filter /FlateDecode " : ""}${dict} /Length ${corpo.length} >>\nstream\n`), corpo, enc("\nendstream\nendobj\n"));
};
const pdf = (...partes: Uint8Array[]) => junta(enc("%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n"), ...partes, enc("%%EOF"));

test("tipo do anexo pelo nome", () => {
  assert.equal(tipoDoAnexo("Contrato"), "contrato");
  assert.equal(tipoDoAnexo("Contrato Ambilev"), "contrato");
  assert.equal(tipoDoAnexo("Termo Adesão J M"), "adesao");
  assert.equal(tipoDoAnexo("Termo_Adesão ERG [assinado]"), "adesao");
  assert.equal(tipoDoAnexo("Proposta Online Acesso equipamentos Sr Cezar 03"), "proposta");
  assert.equal(tipoDoAnexo("TERMO DE DISTRATO"), "distrato");
  assert.equal(tipoDoAnexo("termo de distrato"), "distrato");
  assert.equal(tipoDoAnexo("10ª Alteração contratual"), "documento_empresa");
  assert.equal(tipoDoAnexo("Contrato Social"), "documento_empresa");
  assert.equal(tipoDoAnexo("Aditivo notificações"), "aditivo");
  assert.equal(tipoDoAnexo("Termo de comodato"), "termo");
  assert.equal(tipoDoAnexo("Notificaçao Extrajudicial-13042026"), "outro");
  assert.equal(tipoDoAnexo("COMPROVANTE PGTO REF. BOLETO DEZ/24"), "outro");
  assert.equal(tipoDoAnexo("Contrato", "COMUNICADO DE DISTRATO ENVIADO"), "distrato");
  assert.equal(tipoDoAnexo("CONTRATO CONSTITUICAO REGISTRADO - CPL"), "documento_empresa");
  assert.equal(tipoDoAnexo("CONTRATO DE CONSTITUICAO CONSORCIO RIACHO DOS MACHADOS REGISTRADO NA JUCEMG"), "documento_empresa");
  assert.equal(tipoDoAnexo("E-MAIL REF. MINUTA_CONTRATO-TERMO-ONLINE_RASTREAMENTO x SYNERGIA"), "outro");
  assert.equal(tipoDoAnexo("MINUTA_CONTRATO-TERMO-ONLINE_RASTREAMENTO x SYNERGIA"), "contrato");
  assert.equal(tipoDoAnexo("Contrato J M Lubrificantes-revisado (autenticado) [conformidade]"), "contrato");
  assert.equal(tipoDoAnexo("Certificado de conformidade Autentique"), "outro");
  assert.equal(tipoDoAnexo("Nº 07052021 - XLX Aditivo de Contrato de Locação de Veículo"), "outro");
});

test("nome que diz assinado", () => {
  assert.equal(nomeDizAssinado("Termo_Adesão ERG [assinado]"), true);
  assert.equal(nomeDizAssinado("Contrato assinada"), true);
  assert.equal(nomeDizAssinado("Contrato não assinado"), false);
  assert.equal(nomeDizAssinado("Contrato para assinatura"), false);
  assert.equal(nomeDizAssinado("Contrato"), false);
});

test("PDF com campo de assinatura digital (dentro de stream comprimido)", () => {
  const b = pdf(stream("/Type /ObjStm", "<< /Type /Sig /Filter /Adobe.PPKLite /ByteRange [0 100 200 300] >>"), stream("", "BT (Contrato) Tj ET"));
  const e = evidenciaDoPdf(b, inflar);
  assert.equal(e.digital, true);
  assert.equal(e.temTexto, true);
  assert.equal(assinaturaDoAnexo({ nome: "Contrato", extensao: ".pdf", tipo: "contrato" }, e).assinatura, "digital");
});

test("PDF com marca de plataforma", () => {
  const b = pdf(enc("<< /Producer (Autentique) >>\n"), stream("", "BT (x) Tj ET"));
  const e = evidenciaDoPdf(b, inflar);
  assert.equal(e.digital, false);
  assert.equal(e.plataforma, "Autentique");
  assert.equal(assinaturaDoAnexo({ nome: "Contrato", extensao: ".pdf", tipo: "contrato" }, e).assinatura, "plataforma");
});

test("cláusula que fala de assinatura eletrônica não conta como assinado", () => {
  const b = pdf(stream("", "BT (As partes reconhecem a assinatura eletronica e o ICP-Brasil; assinado digitalmente) Tj ET"));
  const r = assinaturaDoAnexo({ nome: "Contrato", extensao: ".pdf", tipo: "contrato" }, evidenciaDoPdf(b, inflar));
  assert.equal(r.assinatura, "sem_assinatura");
});

test("PDF escaneado (só imagem) e arquivos editáveis", () => {
  const b = pdf(stream("/Subtype /Image /Width 10 /Height 10", "xxxx", false), stream("", "q 1 0 0 1 0 0 cm /Im0 Do Q"));
  const e = evidenciaDoPdf(b, inflar);
  assert.equal(e.temTexto, false);
  assert.equal(e.imagens, 1);
  assert.equal(assinaturaDoAnexo({ nome: "Contrato", extensao: ".pdf", tipo: "contrato" }, e).assinatura, "escaneado");
  assert.equal(assinaturaDoAnexo({ nome: "Termo Adesão J M", extensao: ".docx", tipo: "adesao" }, null).assinatura, "sem_assinatura");
  assert.equal(assinaturaDoAnexo({ nome: "Contrato", extensao: ".jpg", tipo: "contrato" }, null).assinatura, "escaneado");
  assert.equal(assinaturaDoAnexo({ nome: "Contrato [assinado]", extensao: ".docx", tipo: "contrato" }, null).assinatura, "nome");
  assert.equal(assinaturaDoAnexo({ nome: "Proposta", extensao: ".pdf", tipo: "proposta" }, null).assinatura, "nao_se_aplica");
  assert.equal(assinaturaDoAnexo({ nome: "Contrato", extensao: ".pdf", tipo: "contrato" }, null, "HTTP 404").assinatura, "erro");
});

test("status do importado", () => {
  assert.equal(statusImportado("digital", false), "assinado");
  assert.equal(statusImportado("nome", false), "assinado");
  assert.equal(statusImportado("escaneado", true), "assinado");
  assert.equal(statusImportado("escaneado", false), "nao_assinado");
  assert.equal(statusImportado("sem_assinatura", true), "nao_assinado");
  assert.equal(statusImportado("erro", true), "nao_assinado");
});

test("situação do cliente pelo melhor documento", () => {
  assert.equal(situacaoDoCliente([]), "sem_contrato");
  assert.equal(situacaoDoCliente([{ cliente_key: "1", tipo: "proposta", assinatura: "nao_se_aplica" }]), "sem_contrato");
  assert.equal(situacaoDoCliente([{ cliente_key: "1", tipo: "contrato", assinatura: "sem_assinatura" }, { cliente_key: "1", tipo: "aditivo", assinatura: "digital" }]), "assinado");
  assert.equal(situacaoDoCliente([{ cliente_key: "1", tipo: "contrato", assinatura: "sem_assinatura" }, { cliente_key: "1", tipo: "contrato", assinatura: "escaneado" }]), "escaneado");
  assert.equal(situacaoDoCliente([{ cliente_key: "1", tipo: "contrato", assinatura: null }]), "a_ler");
  assert.equal(situacaoDoCliente([{ cliente_key: "1", tipo: "contrato", assinatura: "erro" }]), "sem_assinatura");
  assert.deepEqual(contarSituacoes(["assinado", "assinado", "sem_contrato"]), { assinado: 2, escaneado: 0, sem_assinatura: 0, a_ler: 0, sem_contrato: 1 });
});

test("linha do anexo do GSystem", () => {
  const l = linhaDoAnexo({ Codigo: 50, Area: "Clientes", ItemKey: 498, Nome: "Contrato", Extensao: ".PDF", Data: "2025-01-14T15:33:31.51", Observacao: "", Colaborador: { DisplayName: "Giseli" }, BackblazeUrl: "https://exemplo/arquivo.pdf", ArquivoUrl: "https://exemplo/arquivo.pdf" });
  assert.deepEqual(l, { codigo: 50, cliente_key: "498", nome: "Contrato", extensao: ".pdf", data_anexo: "2025-01-14T15:33:31-03:00", url: "https://exemplo/arquivo.pdf", observacao: null, colaborador: "Giseli", tipo: "contrato" });
  assert.equal(linhaDoAnexo({ Codigo: 1, Area: "Alertas_do_Sistema", ItemKey: 0 }), null);
  assert.equal(linhaDoAnexo({ Codigo: 2, Area: "Clientes", ItemKey: 0 }), null);
});
