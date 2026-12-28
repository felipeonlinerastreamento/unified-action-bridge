/** Server fns da Auditoria de fornecedores (só para quem tem acesso ao Financeiro). */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertFinance } from "@/lib/finance.functions";

const dia = z.number().int().min(1).max(31).nullable();
const data10 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const valor = z.number().min(0).max(10_000_000);

export const importarBaseCustosFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    valeDesde: data10.nullable(),
    base: z.array(z.object({
      nome: z.string().trim().min(1).max(120), tipo: z.enum(["plataforma", "chip"]), ciclo_inicio: dia, ciclo_fim: dia, dia_vencimento: dia,
      tarifas: z.array(z.object({ servico: z.string().trim().min(1).max(120), min: valor, max: valor, observacao: z.string().max(300).nullable() })).max(100),
    })).min(1).max(100),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const { importarBase } = await import("@/lib/finance-auditoria.server");
    return importarBase(data.base, data.valeDesde, userId);
  });

export const conferirMedicaoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    fornecedorId: z.string().uuid(), mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), valorNota: valor.nullable(), arquivo: z.string().max(300).nullable(), substituir: z.boolean(),
    itens: z.array(z.object({ identificador: z.string().min(1).max(200), servico: z.string().max(200).nullable(), valor: z.number().min(-10_000_000).max(10_000_000), dias: z.number().int().min(0).max(400).nullable() })).min(1).max(20_000),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertFinance(supabase);
    const { conferirMedicao } = await import("@/lib/finance-auditoria.server");
    return conferirMedicao(data, userId);
  });

export const conclusoesAuditoriaFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertFinance((context as any).supabase);
    const { conclusoesAuditoria } = await import("@/lib/finance-auditoria.server");
    return conclusoesAuditoria();
  });
