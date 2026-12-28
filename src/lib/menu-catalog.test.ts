import { describe, it as test } from "node:test";
import { strict as assert } from "node:assert";
import { MENU_CATALOG, URL_TO_MENU_SLUG, DEFAULT_OPERATOR_MENUS, canAccessAgendaPath, isApplicationPath, isComunicacaoPath, isContatosPath, isGestaoPath, menuSectionOf } from "./menu-catalog";

describe("Liberação individual da Agenda", () => {
  for (const submenu of ["atividades", "timeline", "mapa", "solicitacoes"]) {
    test(`${submenu} tem permissão própria e só abre quando liberado`, () => {
      const slug = `agenda.${submenu}`;
      const path = `/agenda/${submenu}`;
      assert.equal(MENU_CATALOG.some((item) => item.slug === slug), true);
      assert.equal(URL_TO_MENU_SLUG[path], slug);
      assert.equal(canAccessAgendaPath(path, (allowed) => allowed === slug), true);
      assert.equal(canAccessAgendaPath(path, () => false), false);
      assert.equal(DEFAULT_OPERATOR_MENUS.includes(slug), false);
    });
  }
  test("liberar Timeline não libera Mapa nem Solicitações", () => {
    const canSee = (slug: string) => slug === "agenda.timeline";
    assert.equal(canAccessAgendaPath("/agenda/timeline", canSee), true);
    assert.equal(canAccessAgendaPath("/agenda/mapa", canSee), false);
    assert.equal(canAccessAgendaPath("/agenda/solicitacoes", canSee), false);
  });
});
describe("Grupo Aplicações", () => {
  const section = (slug: string) => menuSectionOf(MENU_CATALOG.find((m) => m.slug === slug)!);
  test("Painel TV e Assistente IA ficam em Aplicações; Gamificação em Configurações", () => {
    for (const slug of ["painel-tv", "assistente-ia"]) assert.equal(section(slug), "apps");
    assert.equal(section("gamificacao"), "config");
  });
  test("Catálogo (ex-Instalação) fica em Aplicações, com permissão própria e fora dos menus padrão de operador", () => {
    assert.equal(section("instalacao"), "apps");
    assert.equal(URL_TO_MENU_SLUG["/instalacao"], "instalacao");
    assert.equal(isApplicationPath("/instalacao"), true);
    assert.equal(URL_TO_MENU_SLUG["/catalogo"], "instalacao");
    assert.equal(isApplicationPath("/catalogo"), true);
    assert.equal(DEFAULT_OPERATOR_MENUS.includes("instalacao"), false);
  });
  test("Agenda continua com permissão por submenu dentro de Aplicações", () => {
    assert.equal(section("agenda.mapa"), "agenda");
  });
  test("outros menus não mudam de lugar", () => {
    assert.equal(section("contatos"), "main");
    assert.equal(section("config.assistente-ia"), "config");
  });
  test("grupo abre nas páginas das aplicações", () => {
    assert.equal(isApplicationPath("/agenda/timeline"), true);
    assert.equal(isApplicationPath("/gamificacao/loja"), true);
    assert.equal(isApplicationPath("/gamificacao/admin"), false);
    assert.equal(isApplicationPath("/painel-tv"), true);
    assert.equal(isApplicationPath("/configuracoes/assistente-ia"), false);
    assert.equal(isApplicationPath("/crm"), false);
  });
});

describe("Grupo Gestão e abas de Contatos", () => {
  const section = (slug: string) => menuSectionOf(MENU_CATALOG.find((m) => m.slug === slug)!);
  test("Contratos e Relatórios ficam em Gestão, com o mesmo slug de permissão", () => {
    assert.equal(section("contratos"), "gestao");
    assert.equal(section("relatorios"), "gestao");
    assert.equal(section("estoque"), "gestao");
    assert.equal(isGestaoPath("/estoque/produtos"), true);
    assert.equal(URL_TO_MENU_SLUG["/contratos"], "contratos");
    assert.equal(URL_TO_MENU_SLUG["/relatorios"], "relatorios");
  });
  test("grupo Gestão abre nas páginas dele", () => {
    for (const p of ["/rh", "/contratos", "/financeiro/agenda", "/relatorios"]) assert.equal(isGestaoPath(p), true);
    assert.equal(isGestaoPath("/contatos"), false);
  });
  test("Empresas é aba de Contatos e mantém a permissão própria", () => {
    assert.equal(URL_TO_MENU_SLUG["/empresas"], "empresas");
    assert.equal(section("empresas"), "main");
    assert.equal(isContatosPath("/empresas"), true);
    assert.equal(isContatosPath("/contatos"), true);
    assert.equal(isContatosPath("/contratos"), false);
  });
});

describe("Comunicação interna", () => {
  test("Comunicados vale para toda a equipe (sem slug de liberação por setor)", () => {
    assert.equal(URL_TO_MENU_SLUG["/comunicados"], undefined);
    assert.equal(MENU_CATALOG.some((m) => m.slug === "comunicados"), false);
  });
  test("grupo abre no Chat e nos Comunicados", () => {
    assert.equal(isComunicacaoPath("/chat-operadores"), true);
    assert.equal(isComunicacaoPath("/comunicados"), true);
    assert.equal(isComunicacaoPath("/central"), false);
  });
});
