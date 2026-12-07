// Pós-venda: lembretes do cliente (lembrete livre, vencimento de item oferecido, passar para Agendamento)
// e a observação da empresa (Contatos › Empresas).
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Bell, CalendarClock, Check, Loader2, Paperclip, Plus, StickyNote, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { hojeSP } from "@/lib/finance";
import { TIPOS_LEMBRETE, dataSugerida, formatosDocumento, lembrarEmISO, type TipoLembrete } from "@/lib/posvenda-lembretes";

const db = supabase as any;

type Lembrete = {
  id: string; tipo: TipoLembrete; titulo: string; mensagem: string | null; item_nome: string | null;
  vence_em: string | null; lembrar_em: string; ativo: boolean; enviado_em: string | null; concluido_em: string | null;
};

const dataHoraBR = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dataBR = (d: string) => d.split("-").reverse().join("/");

/** Observação da empresa (Contatos › Empresas), achada pelo CNPJ/CPF do cliente. */
export function ObservacaoEmpresa({ documento }: { documento: string }) {
  const formatos = formatosDocumento(documento);
  const { data } = useQuery({
    queryKey: ["posvenda-obs-empresa", documento],
    enabled: formatos.length > 0,
    queryFn: async () => {
      const { data } = await db.from("companies").select("id, name, notes").in("cnpj", formatos).limit(5);
      return ((data || []) as any[]).filter((c) => String(c.notes || "").trim());
    },
  });
  if (!data?.length) return null;
  return (
    <div className="rounded-md border border-amber-300/60 bg-amber-50/60 dark:bg-amber-950/20 p-3 text-sm space-y-1">
      <div className="font-medium flex items-center gap-1"><StickyNote className="h-4 w-4" />Observação da empresa</div>
      {data.map((c: any) => <p key={c.id} className="whitespace-pre-wrap">{c.notes}</p>)}
    </div>
  );
}

export function LembretesPosVenda({ carteiraId, nomeCliente }: { carteiraId: string; nomeCliente: string }) {
  const qc = useQueryClient();
  const hoje = hojeSP();
  const [aberto, setAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [f, setF] = useState({ tipo: "lembrete" as TipoLembrete, titulo: "", mensagem: "", itemId: "", venceEm: "", data: dataSugerida("lembrete", hoje), hora: "09:00" });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const { data: lembretes = [], isLoading } = useQuery({
    queryKey: ["posvenda-lembretes", carteiraId],
    queryFn: async () => {
      const { data, error } = await db.from("crm_posvenda_lembretes").select("*").eq("carteira_id", carteiraId).order("lembrar_em", { ascending: false });
      if (error) throw error;
      return (data || []) as Lembrete[];
    },
  });
  const { data: itens = [] } = useQuery({
    queryKey: ["crm-categories-ativas"],
    enabled: aberto,
    queryFn: async () => {
      const { data } = await db.from("crm_categories").select("id, name, ativo").order("name");
      return ((data || []) as any[]).filter((c) => c.ativo !== false);
    },
  });
  const itemNome = useMemo(() => itens.find((i: any) => i.id === f.itemId)?.name || "", [itens, f.itemId]);

  const mudarTipo = (tipo: TipoLembrete) => setF((p) => ({ ...p, tipo, data: dataSugerida(tipo, hoje, p.venceEm || undefined), hora: tipo === "agendamento" ? new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : p.hora }));
  const mudarVencimento = (v: string) => setF((p) => ({ ...p, venceEm: v, data: v ? dataSugerida("vencimento", hoje, v) : p.data }));

  const salvar = async () => {
    if (f.tipo === "vencimento" && (!f.itemId || !f.venceEm)) return toast.error("Escolha o item oferecido e a data de vencimento.");
    if (f.tipo === "lembrete" && !f.titulo.trim()) return toast.error("Escreva o lembrete.");
    if (!f.data) return toast.error("Informe quando avisar.");
    const titulo = f.titulo.trim() || (f.tipo === "vencimento" ? `Vencimento ${itemNome}` : f.tipo === "agendamento" ? `Agendar ${nomeCliente}` : "Lembrete");
    setSalvando(true);
    const { error } = await db.from("crm_posvenda_lembretes").insert({
      carteira_id: carteiraId,
      tipo: f.tipo,
      titulo: titulo.slice(0, 200),
      mensagem: f.mensagem.trim() || null,
      item_id: f.tipo === "vencimento" ? f.itemId : null,
      item_nome: f.tipo === "vencimento" ? itemNome : null,
      vence_em: f.tipo === "vencimento" ? f.venceEm : null,
      lembrar_em: lembrarEmISO(f.data, f.hora),
    });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(f.tipo === "agendamento" ? "Cliente passado para o Agendamento." : "Lembrete criado.");
    setAberto(false);
    setF({ tipo: "lembrete", titulo: "", mensagem: "", itemId: "", venceEm: "", data: dataSugerida("lembrete", hoje), hora: "09:00" });
    qc.invalidateQueries({ queryKey: ["posvenda-lembretes", carteiraId] });
  };

  const concluir = async (l: Lembrete) => {
    const { error } = await db.from("crm_posvenda_lembretes").update({ ativo: false, concluido_em: new Date().toISOString() }).eq("id", l.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["posvenda-lembretes", carteiraId] });
  };
  const excluir = async (l: Lembrete) => {
    const { error } = await db.from("crm_posvenda_lembretes").delete().eq("id", l.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["posvenda-lembretes", carteiraId] });
  };

  const situacao = (l: Lembrete) =>
    l.concluido_em ? <Badge variant="outline" className="text-[10px]">Concluído</Badge>
      : l.enviado_em ? <Badge variant="outline" className="text-[10px] border-amber-400 text-amber-700">Avisado</Badge>
      : <Badge variant="outline" className="text-[10px] border-blue-300 text-blue-700">Agendado</Badge>;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium flex items-center gap-1"><Bell className="h-4 w-4" />Lembretes</div>
        {!aberto && <Button size="sm" variant="outline" onClick={() => setAberto(true)}><Plus className="h-4 w-4 mr-1" />Novo lembrete</Button>}
      </div>

      {aberto && (
        <div className="rounded-md border p-3 space-y-3">
          <div>
            <Label>Tipo</Label>
            <Select value={f.tipo} onValueChange={(v) => mudarTipo(v as TipoLembrete)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{TIPOS_LEMBRETE.map((t) => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground mt-1">{TIPOS_LEMBRETE.find((t) => t.key === f.tipo)?.ajuda}</p>
          </div>
          {f.tipo === "vencimento" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Item oferecido</Label>
                <Select value={f.itemId} onValueChange={(v) => set("itemId", v)}>
                  <SelectTrigger><SelectValue placeholder="Escolha o item" /></SelectTrigger>
                  <SelectContent>{itens.map((i: any) => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label>Vence em</Label><Input type="date" value={f.venceEm} onChange={(e) => mudarVencimento(e.target.value)} /></div>
            </div>
          )}
          <div><Label>{f.tipo === "lembrete" ? "Lembrete" : "Título (opcional)"}</Label>
            <Input value={f.titulo} maxLength={200} onChange={(e) => set("titulo", e.target.value)}
              placeholder={f.tipo === "agendamento" ? "Ex.: instalar 3 câmeras" : f.tipo === "vencimento" ? "Ex.: renovar contrato do item" : "Ex.: retornar sobre a proposta"} />
          </div>
          <div><Label>Observação</Label><Textarea rows={2} value={f.mensagem} onChange={(e) => set("mensagem", e.target.value)} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>{f.tipo === "agendamento" ? "Avisar o Agendamento em" : "Avisar em"}</Label><Input type="date" value={f.data} onChange={(e) => set("data", e.target.value)} /></div>
            <div><Label>Hora</Label><Input type="time" value={f.hora} onChange={(e) => set("hora", e.target.value)} /></div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setAberto(false)} disabled={salvando}>Cancelar</Button>
            <Button size="sm" onClick={salvar} disabled={salvando}>
              {salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              {f.tipo === "agendamento" ? "Passar para Agendamento" : "Criar lembrete"}
            </Button>
          </div>
        </div>
      )}

      {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : lembretes.length === 0 && !aberto ? (
        <p className="text-sm text-muted-foreground">Nenhum lembrete.</p>
      ) : (
        lembretes.map((l) => (
          <div key={l.id} className="text-sm border-l-2 pl-2 py-0.5 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap">
                <CalendarClock className="h-3 w-3" />{dataHoraBR(l.lembrar_em)} · {TIPOS_LEMBRETE.find((t) => t.key === l.tipo)?.label} {situacao(l)}
              </div>
              <div>{l.titulo}{l.vence_em ? ` · vence ${dataBR(l.vence_em)}` : ""}</div>
              {l.mensagem && <div className="text-xs text-muted-foreground whitespace-pre-wrap">{l.mensagem}</div>}
            </div>
            {!l.concluido_em && (
              <div className="flex shrink-0">
                <Button size="icon" variant="ghost" className="h-7 w-7" title="Concluir" onClick={() => concluir(l)}><Check className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" title="Excluir" onClick={() => excluir(l)}><Trash2 className="h-4 w-4" /></Button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

/** Anexos do cliente da carteira (contratos, propostas, fotos...). Bucket privado crm-projetos, pasta carteira/<id>/. */
export function AnexosPosVenda({ carteiraId }: { carteiraId: string }) {
  const qc = useQueryClient();
  const [enviando, setEnviando] = useState(false);
  const anexos = useQuery({
    queryKey: ["posvenda-anexos", carteiraId],
    queryFn: async () => {
      const { data, error } = await db.from("crm_posvenda_anexos").select("id, nome, path, tamanho, created_at").eq("carteira_id", carteiraId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []) as { id: string; nome: string; path: string; tamanho: number | null; created_at: string }[];
    },
  });
  const enviar = async (files: FileList | null) => {
    if (!files?.length) return;
    setEnviando(true);
    try {
      for (const f of Array.from(files)) {
        if (f.size > 25 * 1024 * 1024) { toast.error(`${f.name}: limite de 25 MB.`); continue; }
        const limpo = f.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_");
        const path = `carteira/${carteiraId}/${Date.now()}_${limpo}`;
        const up = await supabase.storage.from("crm-projetos").upload(path, f, { contentType: f.type || undefined });
        if (up.error) throw new Error(up.error.message);
        const { error } = await db.from("crm_posvenda_anexos").insert({ carteira_id: carteiraId, nome: f.name, path, tamanho: f.size, tipo: f.type || null });
        if (error) { await supabase.storage.from("crm-projetos").remove([path]); throw new Error(error.message); }
      }
      toast.success("Anexo(s) enviado(s).");
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enviar o anexo.");
    } finally {
      setEnviando(false);
      qc.invalidateQueries({ queryKey: ["posvenda-anexos", carteiraId] });
    }
  };
  const abrir = async (path: string) => {
    const { data, error } = await supabase.storage.from("crm-projetos").createSignedUrl(path, 600);
    if (error || !data) return toast.error(error?.message ?? "Não foi possível abrir.");
    window.open(data.signedUrl, "_blank", "noopener");
  };
  const remover = async (a: { id: string; path: string }) => {
    if (!confirm("Excluir este anexo?")) return;
    const { error } = await db.from("crm_posvenda_anexos").delete().eq("id", a.id);
    if (error) return toast.error(error.message);
    await supabase.storage.from("crm-projetos").remove([a.path]);
    qc.invalidateQueries({ queryKey: ["posvenda-anexos", carteiraId] });
  };
  const tamanho = (b: number | null) => (b == null ? "" : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium flex items-center gap-1"><Paperclip className="h-4 w-4" />Anexos</div>
        <label className={`inline-flex items-center gap-1 rounded-md border px-3 h-8 text-sm cursor-pointer hover:bg-accent ${enviando ? "opacity-60 pointer-events-none" : ""}`}>
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Anexar
          <input type="file" multiple className="hidden" onChange={(e) => { void enviar(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
      {anexos.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : anexos.error ? (
        <p className="text-sm text-destructive">Não foi possível carregar os anexos.</p>
      ) : (anexos.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum anexo.</p>
      ) : (
        (anexos.data ?? []).map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-2 text-sm border rounded-md px-2 py-1">
            <button type="button" className="truncate text-left hover:underline" onClick={() => abrir(a.path)}>{a.nome}</button>
            <div className="flex items-center gap-2 shrink-0 text-xs text-muted-foreground">
              {tamanho(a.tamanho)} · {new Date(a.created_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
              <Button size="icon" variant="ghost" className="h-7 w-7" title="Excluir" onClick={() => remover(a)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
