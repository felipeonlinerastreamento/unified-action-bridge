import { expect, test } from "bun:test";
import { assinarComoResponsavel as a } from "./bot-aprendizado";
test("x",()=>{
  expect(a("Oi", "Felipe Damasceno")).toBe("_*Felipe*_\nOi");
  expect(a("Oi", null)).toBe("Oi");
  expect(a("_*Felipe*_\nOi", "Felipe")).toBe("_*Felipe*_\nOi");
  expect(a("Felipe: Oi", "Felipe")).toBe("Felipe: Oi");
});
