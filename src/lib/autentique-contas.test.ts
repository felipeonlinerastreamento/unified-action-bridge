import { expect, test } from "bun:test";
import { contaDoContrato } from "@/lib/autentique.server";

test("contrato sem marca é da conta principal; marcado é da segunda", () => {
  expect(contaDoContrato({ dados: { importado: true } })).toBe("principal");
  expect(contaDoContrato(null)).toBe("principal");
  expect(contaDoContrato({ dados: { conta_autentique: "segunda" } })).toBe("segunda");
});
