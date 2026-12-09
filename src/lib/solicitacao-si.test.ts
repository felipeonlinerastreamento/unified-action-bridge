import { expect, test } from "bun:test";
import { escolherClienteSi, escolherTipoServico } from "./solicitacao-si";

const nome = (x: { name: string }) => x.name;
test("cliente do SI pelo nome", () => {
  const lista = [{ name: "ONLINE RASTREAMENTO LTDA" }, { name: "Outra" }];
  expect(escolherClienteSi(lista, "Online Rastreamento", nome)?.name).toBe("ONLINE RASTREAMENTO LTDA");
  expect(escolherClienteSi([{ name: "X" }, { name: "Y" }], "Online Rastreamento", nome)).toBeNull();
});
test("tipo de serviço pela solicitação", () => {
  const tipos = [{ name: "Instalação com acessório" }, { name: "Instalação" }, { name: "Manutenção" }, { name: "Retirada" }];
  expect(escolherTipoServico(tipos, "instalacao", nome)?.name).toBe("Instalação");
  expect(escolherTipoServico(tipos, "manutencao", nome)?.name).toBe("Manutenção");
  expect(escolherTipoServico(tipos, "Retirada", nome)?.name).toBe("Retirada");
  expect(escolherTipoServico(tipos, "", nome)).toBeNull();
});
