// Esquemas de entrada comuns às ferramentas de leitura do Financeiro.
import { z } from "zod";

export const mesSchema = z.string().regex(/^\d{4}-\d{2}$/, "Use AAAA-MM");
export const empresaSchema = z
  .string()
  .max(20)
  .optional()
  .nullable()
  .describe("Código da empresa (ex.: OR, como em financeiro_categorias) ou SEM para lançamentos sem empresa. Vazio = todas.");
export const regimeSchema = z
  .enum(["competencia", "caixa"])
  .optional()
  .describe("competencia (padrão): pelo mês de competência. caixa: só o que foi pago/recebido, pela data do pagamento.");
