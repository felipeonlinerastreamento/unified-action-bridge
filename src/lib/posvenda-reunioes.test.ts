import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import {
  extrairEmails, emailsExternos, vincularReuniao, idPastaDrive, tituloDoArquivo, lerAnaliseIa,
  resumoDoContato, pendenciasAbertas, type ClienteParaVinculo,
} from "./posvenda-reunioes";

const clientes: ClienteParaVinculo[] = [
  { carteiraId: "c1", nome: "Transportes Silva LTDA", emails: ["joao@silvatransportes.com.br", "financeiro@silvatransportes.com.br"] },
  { carteiraId: "c2", nome: "Mineração Boa Vista S/A", emails: ["ana.souza@gmail.com", "compras@boavista.com.br"] },
  { carteiraId: "c3", nome: "Logística Alfa", emails: ["contato@grupoalfa.com"] },
  { carteiraId: "c4", nome: "Alfa Distribuidora", emails: ["vendas@grupoalfa.com"] },
];

describe("posvenda-reunioes", () => {
  it("extrai e-mails sem repetir e em minúsculas", () => {
    assert.deepEqual(extrairEmails("Participantes: Joao@SilvaTransportes.com.br, felipe@onlinerastreamento.com.br; joao@silvatransportes.com.br."),
      ["joao@silvatransportes.com.br", "felipe@onlinerastreamento.com.br"]);
  });

  it("descarta e-mails internos e do tl;dv", () => {
    assert.deepEqual(emailsExternos(["felipe@onlinerastreamento.com.br", "x@seuinstalador.com.br", "noreply@tldv.io", "a@b.com"]), ["a@b.com"]);
  });

  it("liga pelo e-mail exato, inclusive Gmail cadastrado", () => {
    const v = vincularReuniao({ titulo: "Alinhamento", emails: ["ana.souza@gmail.com", "felipe@onlinerastreamento.com.br"] }, clientes);
    assert.equal(v.carteiraId, "c2");
    assert.equal(v.como, "email");
  });

  it("liga pelo domínio corporativo quando o e-mail exato não está cadastrado", () => {
    const v = vincularReuniao({ titulo: "Reunião", emails: ["maria@silvatransportes.com.br"] }, clientes);
    assert.equal(v.carteiraId, "c1");
    assert.equal(v.como, "dominio");
  });

  it("Gmail desconhecido não liga por domínio", () => {
    const v = vincularReuniao({ titulo: "Reunião", emails: ["outra.pessoa@gmail.com"] }, clientes);
    assert.equal(v.carteiraId, null);
  });

  it("domínio de dois clientes fica a vincular", () => {
    const v = vincularReuniao({ titulo: "Reunião", emails: ["novo@grupoalfa.com"] }, clientes);
    assert.equal(v.carteiraId, null);
    assert.match(v.detalhe, /mais de um cliente/);
  });

  it("liga pelo nome no título quando não há e-mail", () => {
    const v = vincularReuniao({ titulo: "Pós-venda Transportes Silva - pendências", emails: [] }, clientes);
    assert.equal(v.carteiraId, "c1");
    assert.equal(v.como, "nome");
  });

  it("nome parcial não liga (Silva sozinho não é Transportes Silva)", () => {
    const v = vincularReuniao({ titulo: "Conversa com Silva", emails: [] }, clientes);
    assert.equal(v.carteiraId, null);
  });

  it("pega o ID da pasta de vários formatos de link", () => {
    assert.equal(idPastaDrive("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing"), "1AbCdEfGhIjKlMnOp");
    assert.equal(idPastaDrive("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp"), "1AbCdEfGhIjKlMnOp");
    assert.equal(idPastaDrive("1AbCdEfGhIjKlMnOp"), "1AbCdEfGhIjKlMnOp");
    assert.equal(idPastaDrive("pasta qualquer"), null);
  });

  it("limpa o título do arquivo", () => {
    assert.equal(tituloDoArquivo("tl;dv - Reunião Silva.docx"), "Reunião Silva");
    assert.equal(tituloDoArquivo(""), "Reunião");
  });

  it("lê o JSON da IA mesmo com texto em volta", () => {
    const r = lerAnaliseIa('Segue:\n```json\n{"resumo":"Tratamos a troca.","pendencias":[{"texto":"Enviar proposta","responsavel":"Online","prazo":"2026-12-20"},{"texto":"Ver frota","prazo":"amanhã"},"Ligar sexta"],"emails":["a@b.com"]}\n```');
    assert.equal(r.resumo, "Tratamos a troca.");
    assert.equal(r.pendencias.length, 3);
    assert.equal(r.pendencias[0].prazo, "2026-12-20");
    assert.equal(r.pendencias[1].prazo, null);
    assert.equal(r.pendencias[2].texto, "Ligar sexta");
    assert.deepEqual(r.emails, ["a@b.com"]);
  });

  it("resposta sem JSON vira só resumo", () => {
    const r = lerAnaliseIa("não consegui");
    assert.equal(r.resumo, "não consegui");
    assert.equal(r.pendencias.length, 0);
  });

  it("monta o texto do contato e conta pendências abertas", () => {
    const p = [{ texto: "A", responsavel: null, prazo: null, feita: false }, { texto: "B", responsavel: null, prazo: null, feita: true }];
    assert.match(resumoDoContato("Silva", "Ok.", p), /Pendências: A; B/);
    assert.equal(pendenciasAbertas(p), 1);
    assert.equal(pendenciasAbertas(null), 0);
  });
});
