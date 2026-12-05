// Sistema do Seu Instalador → Gestão: conversa finalizada lá finaliza a mesma conversa aqui
// (canal de outra empresa cujo nome contém "Instalador"). Autenticado pela mesma chave da integração.
import { telefonesEquivalentes } from "@/lib/seu-instalador-sync";
export { chaveConfere } from "@/lib/seu-instalador-sync";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function finalizarPeloSeuInstalador(input: { telefone: string; isGroup: boolean }) {
  const { data: canais } = await supabaseAdmin.from("channels").select("id, empresa");
  const ids = ((canais || []) as any[]).filter((c) => /instalador/i.test(String(c.empresa || ""))).map((c) => c.id);
  if (!ids.length) return { finalizadas: 0 };
  const digitos = String(input.telefone || "").replace(/\D/g, "");
  if (digitos.length < 8) return { finalizadas: 0 };
  let q = (supabaseAdmin as any)
    .from("zapi_chats")
    .select("id")
    .in("channel_id", ids)
    .not("status", "in", "(finalizado)");
  q = input.isGroup ? q.ilike("phone", `${digitos}%`) : q.in("phone", telefonesEquivalentes(digitos));
  const { data: chats, error } = await q;
  if (error) throw new Error(error.message);
  const lista = (chats || []) as Array<{ id: string }>;
  if (lista.length) {
    const { error: ue } = await (supabaseAdmin as any)
      .from("zapi_chats")
      .update({ status: "finalizado", assigned_to: null, closed_at: new Date().toISOString() })
      .in("id", lista.map((c) => c.id));
    if (ue) throw new Error(ue.message);
  }
  return { finalizadas: lista.length };
}
