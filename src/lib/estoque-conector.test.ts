import { describe, expect, test } from "bun:test";
import { acharTecnico, camposDoMovimento, conferirMovimento, destinoDe, mesmaSerie } from "./estoque-conector";

const chip = "8955051111111111111";

describe("estoque pelo Claude", () => {
  test("situação falada vira a chave", () => {
    expect(destinoDe("Com o técnico")).toBe("com_tecnico");
    expect(destinoDe("em_manutencao")).toBe("em_manutencao");
    expect(destinoDe("Manutenção")).toBe("em_manutencao");
    expect(destinoDe("instalado")).toBeNull();
    expect(destinoDe("reservado")).toBeNull();
  });

  test("envio ao técnico exige o nome e segue as transições", () => {
    expect(conferirMovimento({ serie: "1", situacao: "disponivel" }, "com_tecnico", { tecnico: "" })).not.toBeNull();
    expect(conferirMovimento({ serie: "1", situacao: "disponivel" }, "com_tecnico", { tecnico: "João" })).toBeNull();
    expect(conferirMovimento({ serie: "1", situacao: "entregue_base" }, "com_tecnico", { tecnico: "João" })).toContain("não pode");
    expect(conferirMovimento({ serie: "1", situacao: "com_tecnico" }, "com_tecnico", { tecnico: "João" })).toContain("Já está");
  });

  test("o que volta do campo passa pela manutenção e liberar exige chip", () => {
    expect(conferirMovimento({ serie: "1", situacao: "entregue_base" }, "disponivel", { chip })).toContain("não pode");
    expect(conferirMovimento({ serie: "1", situacao: "em_manutencao", chip: "" }, "disponivel")).not.toBeNull();
    expect(conferirMovimento({ serie: "1", situacao: "em_manutencao", chip }, "disponivel")).toBeNull();
  });

  test("série nova do GSystem só entra liberada, com chip e sem placa", () => {
    expect(conferirMovimento(null, "disponivel", { noGsystem: false, chip })).toContain("não encontrada");
    expect(conferirMovimento(null, "com_tecnico", { noGsystem: true, tecnico: "Ana", chip })).toContain("liberado");
    expect(conferirMovimento(null, "disponivel", { noGsystem: true, vinculadoPlaca: true, chip })).toContain("placa");
    expect(conferirMovimento(null, "disponivel", { noGsystem: true, chip: "" })).not.toBeNull();
    expect(conferirMovimento(null, "disponivel", { noGsystem: true, chip })).toBeNull();
  });

  test("campos gravados", () => {
    const c = camposDoMovimento("com_tecnico", { tecnico: " João Silva ", observacao: "", agora: "2026-12-10T00:00:00Z" });
    expect(c).toEqual({ situacao: "com_tecnico", updated_at: "2026-12-10T00:00:00Z", tecnico_nome: "João Silva" });
    const d = camposDoMovimento("disponivel", { userId: "u", userNome: "Cauã", agora: "t" });
    expect(d.liberado_por_nome).toBe("Cauã");
    expect(d.chamado_id).toBeNull();
  });

  test("técnico pelo nome falado", () => {
    const nomes = ["João Silva", "João Pereira", "Marcos Antônio", "marcos antonio"];
    expect(acharTecnico("marcos", nomes).nome).toBeNull(); // dois cadastros com o mesmo nome
    expect(acharTecnico("joao silva", nomes).nome).toBe("João Silva");
    expect(acharTecnico("João", nomes).candidatos).toEqual(["João Silva", "João Pereira"]);
    expect(acharTecnico("Pereira", nomes).nome).toBe("João Pereira");
  });

  test("série comparável", () => {
    expect(mesmaSerie("0012.345-6", "123456")).toBe(true);
    expect(mesmaSerie("", "")).toBe(false);
  });
});
