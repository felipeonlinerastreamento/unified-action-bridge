import { createServerFn } from "@tanstack/react-start";
import { codigoTipoOportunidade } from "./crm-tipo-oportunidade";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Bloqueia no servidor quem não tem a aba do CRM liberada (mesma regra do menu). */
async function assertCrmTab(supabase: any, tab: string) {
  const { data, error } = await supabase.rpc("crm_tab_allowed", { _tab: tab });
  if (error || data !== true) throw new Error("Você não tem acesso a esta aba do CRM.");
}

// ============== TASKS ==============
const taskInput = z.object({
  id: z.string().uuid().optional(),
  contact_id: z.string().uuid().nullable().optional(),
  company_id: z.string().uuid().nullable().optional(),
  task_type: z.string().max(40).default("followup"),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).default(""),
  due_date: z.string().nullable().optional(),
  priority: z.enum(["baixa", "media", "alta", "urgente"]).default("media"),
  assigned_to: z.string().uuid().nullable().optional(),
});

export const upsertCrmTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(taskInput.parse)
  .handler(async ({ data, context }) => {
    await assertCrmTab(context.supabase, "tarefas");
    const { supabase, userId } = context;
    const payload: any = {
      contact_id: data.contact_id ?? null,
      company_id: data.company_id ?? null,
      task_type: data.task_type,
      title: data.title,
      description: data.description,
      due_date: data.due_date ?? null,
      priority: data.priority,
      assigned_to: data.assigned_to ?? null,
    };
    if (data.id) {
      const { error } = await supabase.from("crm_tasks").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { data: row, error } = await supabase
      .from("crm_tasks")
      .insert({ ...payload, created_by: userId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row!.id };
  });

export const completeCrmTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid(), note: z.string().max(2000).default("") }).parse)
  .handler(async ({ data, context }) => {
    await assertCrmTab(context.supabase, "tarefas");
    const { error } = await context.supabase
      .from("crm_tasks")
      .update({ status: "done", completed_at: new Date().toISOString(), completion_note: data.note })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============== OPPORTUNITIES ==============
const optionalUuid = z
  .union([z.string().uuid(), z.literal("")])
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

const contractItemSchema = z.object({
  categoryId: optionalUuid,
  serviceId: optionalUuid,
  name: z.string().max(200).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  unit: z.string().max(40).nullable().optional(),
  quantity: z.number().min(0).default(1),
  activationValue: z.number().min(0).default(0),
  monthlyValue: z.number().min(0).default(0),
});


const oppInput = z.object({
  id: z.string().uuid().optional(),
  title: z.string().min(1).max(200),
  contact_id: z.string().uuid().nullable().optional(),
  company_id: optionalUuid,
  stage_id: optionalUuid,
  expected_value: z.number().min(0).default(0),
  probability: z.number().min(0).max(100).default(0),
  expected_close_date: z.string().nullable().optional(),
  owner_id: optionalUuid,
  source: z.string().max(40).default("manual"),
  opportunity_type: z.string().max(80).default("new").transform(codigoTipoOportunidade),
  notes: z.string().max(4000).default(""),
  contact_name: z.string().max(200).nullable().optional(),
  company_name: z.string().max(200).nullable().optional(),
  contact_phone: z.string().max(40).nullable().optional(),
  contact_email: z.string().max(200).nullable().optional(),
  cnpj: z.string().max(40).nullable().optional(),
  category_id: optionalUuid,
  referral_id: optionalUuid,
  contract_items: z.array(contractItemSchema).default([]),
});

export const upsertOpportunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(oppInput.parse)
  .handler(async ({ data, context }) => {
    await assertCrmTab(context.supabase, "pipeline");
    const { supabase, userId } = context;
    const payload: any = { ...data };
    delete payload.id;
    for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k];
    if (data.id) {
      const { error } = await supabase.from("crm_opportunities").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { data: row, error } = await supabase
      .from("crm_opportunities")
      .insert({ ...payload, created_by: userId, owner_id: data.owner_id ?? userId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row!.id };
  });

export const moveOpportunityStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      stage_id: z.string().uuid(),
      loss_reason: z.string().max(500).optional(),
    }).parse
  )
  .handler(async ({ data, context }) => {
    await assertCrmTab(context.supabase, "pipeline");
    const { supabase } = context;
    const { data: stage } = await supabase
      .from("crm_pipeline_stages")
      .select("is_won, is_lost, default_probability")
      .eq("id", data.stage_id)
      .single();
    const update: any = { stage_id: data.stage_id };
    if (stage?.is_won) {
      update.status = "won";
      update.probability = 100;
      update.closed_at = new Date().toISOString();
    } else if (stage?.is_lost) {
      const reason = (data.loss_reason ?? "").trim();
      if (!reason) throw new Error("Informe o motivo da perda para mover a oportunidade para perdida");
      update.status = "lost";
      update.probability = 0;
      update.closed_at = new Date().toISOString();
      update.loss_reason = reason;
    } else {
      update.status = "open";
      update.probability = stage?.default_probability ?? 0;
      update.closed_at = null;
    }

    const { error } = await supabase.from("crm_opportunities").update(update).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============== RECURRING ==============
const recurringInput = z.object({
  id: z.string().uuid().optional(),
  contact_id: z.string().uuid(),
  cadence: z.enum(["weekly", "biweekly", "monthly", "quarterly", "semiannual", "yearly"]),
  next_run_at: z.string(),
  channel: z.string().max(20).default("whatsapp"),
  template_id: z.string().uuid().nullable().optional(),
  owner_id: z.string().uuid().nullable().optional(),
  notes: z.string().max(2000).default(""),
  is_active: z.boolean().default(true),
});

export const upsertRecurringContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(recurringInput.parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const payload: any = { ...data };
    delete payload.id;
    if (data.id) {
      const { error } = await supabase.from("crm_recurring_contacts").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { data: row, error } = await supabase
      .from("crm_recurring_contacts")
      .insert({ ...payload, created_by: userId })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row!.id };
  });

// ============== POSTSALE / FLOW RULES ==============
const ruleInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(200),
  trigger_type: z
    .enum(["sector", "pipeline_stage", "contact_category", "opportunity_lost"])
    .default("sector"),
  trigger_sector: z.string().max(120).nullable().optional(),
  trigger_category: z.string().max(120).nullable().optional(),
  trigger_stage_id: z.string().uuid().nullable().optional(),
  trigger_category_id: z.string().uuid().nullable().optional(),
  final_category_id: z.string().uuid().nullable().optional(),
  final_stage_id: z.string().uuid().nullable().optional(),
  is_active: z.boolean().default(true),
  steps: z
    .array(
      z.object({
        delay_days: z.number().int().min(0).max(365),
        action_type: z.enum(["task", "whatsapp", "email", "nps"]).default("task"),
        title: z.string().min(1).max(200),
        description: z.string().max(2000).default(""),
        template_id: z.string().uuid().nullable().optional(),
        move_to_category_id: z.string().uuid().nullable().optional(),
        move_to_stage_id: z.string().uuid().nullable().optional(),
      })
    )
    .default([]),
});

export const upsertPostsaleRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ruleInput.parse)
  .handler(async ({ data, context }) => {
    await assertCrmTab(context.supabase, "fluxos");
    const { supabase } = context;
    let id = data.id;
    const baseFields = {
      name: data.name,
      trigger_type: data.trigger_type,
      trigger_sector: data.trigger_sector ?? null,
      trigger_category: data.trigger_category ?? null,
      trigger_stage_id: data.trigger_stage_id ?? null,
      trigger_category_id: data.trigger_category_id ?? null,
      final_category_id: data.final_category_id ?? null,
      final_stage_id: data.final_stage_id ?? null,
      is_active: data.is_active,
    };
    if (id) {
      const { error } = await supabase.from("crm_postsale_rules").update(baseFields).eq("id", id);
      if (error) throw new Error(error.message);
      await supabase.from("crm_postsale_steps").delete().eq("rule_id", id);
    } else {
      const { data: row, error } = await supabase
        .from("crm_postsale_rules")
        .insert(baseFields)
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      id = row!.id;
    }
    if (data.steps.length > 0) {
      const { error: stepsErr } = await supabase.from("crm_postsale_steps").insert(
        data.steps.map((s, i) => ({
          rule_id: id,
          position: i,
          delay_days: s.delay_days,
          action_type: s.action_type,
          title: s.title,
          description: s.description,
          template_id: s.template_id ?? null,
          move_to_category_id: s.move_to_category_id ?? null,
          move_to_stage_id: s.move_to_stage_id ?? null,
        }))
      );
      if (stepsErr) throw new Error(stepsErr.message);
    }
    return { id };
  });

export const deleteOpportunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    await assertCrmTab(context.supabase, "pipeline");
    const { error } = await context.supabase.from("crm_opportunities").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deletePostsaleRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    await assertCrmTab(context.supabase, "fluxos");
    const { error } = await context.supabase.from("crm_postsale_rules").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============== TEMPLATES ==============
const templateInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(200),
  event_type: z.string().max(40).default("manual"),
  channel: z.string().max(20).default("whatsapp"),
  subject: z.string().max(255).nullable().optional(),
  body: z.string().min(1).max(4000),
  is_active: z.boolean().default(true),
});

export const upsertMessageTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(templateInput.parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const payload: any = { ...data };
    delete payload.id;
    if (data.id) {
      const { error } = await supabase.from("crm_message_templates").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { data: row, error } = await supabase
      .from("crm_message_templates")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row!.id };
  });

// Daily job lives in src/lib/crm-daily.server.ts (server-only).

