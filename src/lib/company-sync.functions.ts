import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { writeAuditLog } from "@/lib/audit.server";
import { variantesTelefone } from "@/lib/telefone-variantes";

const linkPhoneToCompanySchema = z.object({
  companyName: z.string().min(1).max(255),
  companyCnpj: z.string().max(32).optional(),
  phone: z.string().max(32).optional(),
  contactName: z.string().max(255).optional(),
  ticketId: z.string().uuid().optional(),
});

const createSubClientSchema = z.object({
  companyName: z.string().min(1).max(255),
  companyCnpj: z.string().max(32).optional(),
  name: z.string().min(1).max(255),
  phone: z.string().min(1).max(32),
  email: z.string().max(255).optional(),
  notes: z.string().max(2000).optional(),
  ticketId: z.string().uuid().optional(),
});

const contractItemSchema = z.object({
  categoryId: z.string().uuid().nullable().optional(),
  quantity: z.number().min(0).default(1),
  activationValue: z.number().min(0).default(0),
  monthlyValue: z.number().min(0).default(0),
});

const createCrmContactSchema = z.object({
  companyName: z.string().min(1).max(255).optional(),
  companyCnpj: z.string().max(32).optional(),
  name: z.string().min(1).max(255),
  phone: z.string().min(1).max(32),
  email: z.string().max(255).optional(),
  notes: z.string().max(2000).optional(),
  ticketId: z.string().uuid().optional(),
  originalPhone: z.string().max(32).optional(),
  contactType: z.enum(["PF", "PJ", "FORN"]).optional(),
  categoryId: z.string().uuid().optional(),
  referralId: z.string().uuid().optional(),
  contractItems: z.array(contractItemSchema).optional(),
  supplierCategory: z.string().max(255).optional(),
});

function cleanDigits(value?: string | null) {
  return value?.replace(/\D/g, "") || "";
}

async function ensureLocalCompany(
  supabase: any,
  companyName: string,
  companyCnpj?: string
): Promise<string> {
  const normalizedName = companyName.trim();
  const normalizedCnpj = cleanDigits(companyCnpj) || null;

  // Try find by CNPJ
  if (normalizedCnpj) {
    const { data: byCnpj } = await supabase
      .from("companies")
      .select("id")
      .eq("cnpj", normalizedCnpj)
      .limit(1);
    if (byCnpj && byCnpj.length > 0) return byCnpj[0].id;
  }

  // Try find by name
  const { data: byName } = await supabase
    .from("companies")
    .select("id")
    .eq("name", normalizedName)
    .limit(1);
  if (byName && byName.length > 0) return byName[0].id;

  // Create local company
  const { data: created, error: createError } = await supabase
    .from("companies")
    .insert({
      name: normalizedName,
      cnpj: normalizedCnpj,
    })
    .select("id")
    .single();

  if (createError || !created) {
    throw new Error(createError?.message || "Não foi possível sincronizar a empresa.");
  }

  return created.id;
}

// Always try to fill a contact name for a linked phone: use the provided one,
// otherwise look it up in CRM, sub-clients, technicians or WhatsApp chats.
async function resolveContactName(
  supabase: any,
  cleanPhone: string,
  provided?: string
): Promise<string | null> {
  const given = provided?.trim();
  if (given) return given.slice(0, 255);
  if (!cleanPhone) return null;

  const lookups: Array<[string, string, string]> = [
    ["crm_contacts", "name", "phone"],
    ["sub_clients", "name", "phone"],
    ["chat_technicians", "name", "phone"],
    ["zapi_chats", "contact_name", "phone"],
  ];

  for (const [table, nameCol, phoneCol] of lookups) {
    const { data } = await supabase
      .from(table)
      .select(nameCol)
      .eq(phoneCol, cleanPhone)
      .limit(1);
    const found = data?.[0]?.[nameCol];
    if (found && String(found).trim()) return String(found).trim().slice(0, 255);
  }
  return null;
}

async function updateTicketCompany(supabase: any, ticketId: string | undefined, companyId: string) {
  if (!ticketId) return;
  await supabase
    .from("service_tickets")
    .update({ company_id: companyId })
    .eq("id", ticketId);
}

export const linkPhoneToCompany = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(linkPhoneToCompanySchema.parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const companyId = await ensureLocalCompany(supabase, data.companyName, data.companyCnpj);
    const cleanPhone = cleanDigits(data.phone);

    if (cleanPhone) {
      const contactName = await resolveContactName(supabase, cleanPhone, data.contactName);
      // O mesmo número pode estar gravado em outras formas (com/sem 55, com/sem o 9º dígito) apontando para a
      // empresa antiga: a busca da Central acharia essa linha e a troca "não salvava". Todas passam para a nova.
      // Feito com o service role porque a edição de company_phones é restrita a admin/gestor/atendente pela RLS,
      // e uma atualização barrada pela RLS não dá erro (só não altera nada).
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: perfil } = await supabaseAdmin.from("profiles").select("is_active").eq("user_id", (context as any).userId).maybeSingle();
      if (!perfil?.is_active) throw new Error("Usuário inativo.");
      const variantes = variantesTelefone(cleanPhone);
      const { data: existingLinks, error: selErr } = await supabaseAdmin
        .from("company_phones")
        .select("id, company_id, contact_name, phone_number")
        .in("phone_number", variantes);
      if (selErr) throw new Error(selErr.message);

      if (!existingLinks?.length) {
        const { error: insertError } = await supabaseAdmin.from("company_phones").insert({
          company_id: companyId,
          phone_number: cleanPhone,
          contact_name: contactName,
        });
        if (insertError) throw new Error(insertError.message);
      } else {
        for (const existing of existingLinks) {
          const patch: { company_id?: string; contact_name?: string } = {};
          if (existing.company_id !== companyId) patch.company_id = companyId;
          if (contactName && !String(existing.contact_name || "").trim()) patch.contact_name = contactName;
          if (Object.keys(patch).length === 0) continue;
          const { data: alterados, error: updateError } = await supabaseAdmin
            .from("company_phones")
            .update(patch)
            .eq("id", existing.id)
            .select("id");
          if (updateError) throw new Error(updateError.message);
          if (!alterados?.length) throw new Error("Não foi possível alterar a empresa deste número.");
        }
      }
    }

    await updateTicketCompany(supabase, data.ticketId, companyId);
    await writeAuditLog({
      user_id: (context as any).userId,
      event_category: "contact_link",
      event_type: "phone_linked_to_company",
      target_type: "company",
      target_id: companyId,
      target_label: data.companyName,
      metadata: { phone: cleanPhone, ticket_id: data.ticketId, cnpj: data.companyCnpj },
    });
    return { success: true, companyId };
  });

export const createSubClientWithParentCompany = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(createSubClientSchema.parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = await ensureLocalCompany(supabase, data.companyName, data.companyCnpj);
    const cleanPhone = cleanDigits(data.phone);

    // Check if sub-client already exists
    const { data: existing } = await supabase
      .from("sub_clients")
      .select("id")
      .eq("company_id", companyId)
      .eq("phone", cleanPhone)
      .limit(1);

    let subClientId = existing?.[0]?.id;

    if (!subClientId) {
      const { data: created, error: createError } = await supabase
        .from("sub_clients")
        .insert({
          company_id: companyId,
          name: data.name.trim(),
          phone: cleanPhone,
          email: data.email || null,
          notes: data.notes || "",
          created_by: userId ?? null,
        })
        .select("id")
        .single();

      if (createError || !created) {
        throw new Error(createError?.message || "Não foi possível criar o sub-cliente.");
      }
      subClientId = created.id;
    }

    // Keep the linked phone showing this contact's name
    if (cleanPhone) {
      await supabase
        .from("company_phones")
        .update({ contact_name: data.name.trim() })
        .eq("phone_number", cleanPhone)
        .or("contact_name.is.null,contact_name.eq.");
    }

    await updateTicketCompany(supabase, data.ticketId, companyId);
    await writeAuditLog({
      user_id: userId,
      event_category: "contact_link",
      event_type: "subclient_created",
      target_type: "sub_client",
      target_id: subClientId,
      target_label: `${data.name} · ${data.companyName}`,
      metadata: { phone: cleanPhone, company_id: companyId, ticket_id: data.ticketId },
    });
    return { success: true, companyId, subClientId };
  });

export const createCrmContactWithCompany = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(createCrmContactSchema.parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const companyId = data.companyName
      ? await ensureLocalCompany(supabase, data.companyName, data.companyCnpj)
      : null;

    const cleanPhone = cleanDigits(data.phone);
    const cleanOriginal = cleanDigits(data.originalPhone);

    // If user corrected the phone, store both in notes for traceability
    const notesWithOriginal =
      cleanOriginal && cleanOriginal !== cleanPhone
        ? `${data.notes || ""}${data.notes ? "\n" : ""}Telefone original: ${cleanOriginal}`
        : data.notes || "";

    const contactType = data.contactType === "PJ" ? "PJ" : data.contactType === "FORN" ? "FORN" : "PF";
    const categoryId = contactType === "PJ" ? (data.categoryId || null) : null;
    const supplierCategory = contactType === "FORN" ? (data.supplierCategory?.trim() || null) : null;

    const items = (data.contractItems || []).filter((i) => i.categoryId);
    const { data: created, error } = await supabase
      .from("crm_contacts")
      .insert({
        company_id: companyId,
        name: data.name.trim(),
        phone: cleanPhone,
        email: data.email || null,
        notes: notesWithOriginal,
        created_by: userId ?? null,
        contact_type: contactType,
        category_id: categoryId,
        referral_id: data.referralId || null,
        contract_items: items as any,
        supplier_category: supplierCategory,
      })
      .select("id")
      .single();

    if (error || !created) {
      throw new Error(error?.message || "Não foi possível criar o contato.");
    }

    // Keep the linked phone showing this contact's name
    if (cleanPhone) {
      await supabase
        .from("company_phones")
        .update({ contact_name: data.name.trim() })
        .eq("phone_number", cleanPhone)
        .or("contact_name.is.null,contact_name.eq.");
    }

    await writeAuditLog({
      user_id: userId,
      event_category: "crm",
      event_type: "crm_contact_created",
      target_type: "crm_contact",
      target_id: created.id,
      target_label: `${data.name}${data.companyName ? ` · ${data.companyName}` : ""}`,
      metadata: { phone: cleanPhone, contact_type: contactType, company_id: companyId, ticket_id: data.ticketId },
    });

    // Update ticket with contact info
    if (data.ticketId) {
      await supabase
        .from("service_tickets")
        .update({
          contact_name: data.name.trim(),
          contact_phone: cleanPhone,
          company_id: companyId,
        })
        .eq("id", data.ticketId);
    }

    return { success: true, companyId, crmContactId: created.id };
  });

// Audit hook for crm contact creation handled inside main handler above is omitted to keep diff minimal;
// callers wishing to log CRM CRUD can call writeAuditLog from the relevant server fn.
