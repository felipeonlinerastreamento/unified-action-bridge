import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ArrowRightLeft, Bell, CheckCircle2, Clock, Download, Loader2, MessageSquare, MoreHorizontal, Paperclip, Pencil, Plus, Search, Thermometer, Trash2, Users } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RECORRENCIAS, TERMOMETROS, diasNaEtapa, envolvidos, filtrarProjetos, foraDoPrazo, proximaEtapa, proximoLembrete, type FiltrosProjeto, type Recorrencia } from "@/lib/crm-projetos";

const db = supabase as any;

type Etapa = { id: string; name: string; position: number; color: string | null; sla_days: number };
type Projeto = {
  id: string; opportunity_id: string | null; etapa_id: string | null; etapa_entered_at: string; title: string;
  produto: string | null; category_id: string | null; previsao_entrega: string | null; company_id: string | null; company_name: string | null; contact_name: string | null; contact_phone: string | null;
  owner_id: string | null; responsaveis?: string[] | null; termometro?: string | null; expected_value: number | null; notes: string | null; status: string; origem: string;
  created_at: string;
};

const VAZIO = { responsaveis: [] as string[], termometro: "", title: "", category_id: "", company_id: "", company_name: "", contact_name: "", contact_phone: "", owner_id: "", notes: "", etapa_id: "", previsao_entrega: "" };
const FILTROS_VAZIOS: FiltrosProjeto = { busca: "", ownerId: "", termometro: "", categoryId: "", campoData: "created_at", de: "", ate: "", mostrarConcluidos: false };

/** Cliente: busca nas empresas cadastradas ou aceita um nome novo digitado. */
function ClienteCampo({ id, nome, onChange }: { id: string; nome: string; onChange: (v: { id: string; nome: string }) => void }) {
  const [aberto, setAberto] = useState(false);
  const termo = nome.trim();
  const { data: empresas = [], isFetching } = useQuery({
    queryKey: ["crm-projetos-empresas", termo],
    enabled: aberto && termo.length >= 2,
    queryFn: async () => ((await supabase.from("companies").select("id, name, cnpj").ilike("name", `%${termo}%`).order("name").limit(15)).data ?? []) as { id: string; name: string; cnpj: string | null }[],
  });
  return (
    <div className="relative">
      <Input value={nome} placeholder="Digite para buscar a empresa ou escreva um nome novo"
        onFocus={() => setAberto(true)} onBlur={() => setTimeout(() => setAberto(false), 150)}
        onChange={(e) => onChange({ id: "", nome: e.target.value })} />
      {id ? <p className="text-[11px] text-green-700 mt-0.5">Empresa cadastrada vinculada.</p>
        : termo ? <p className="text-[11px] text-muted-foreground mt-0.5">Nome livre (não vinculado a uma empresa cadastrada).</p> : null}
      {aberto && termo.length >= 2 && (
        <div className="absolute z-50 mt-1 w-full max-h-56 overflow-y-auto rounded-md border bg-popover shadow">
          {isFetching && <div className="px-2 py-1.5 text-xs text-muted-foreground">Buscando…</div>}
          {!isFetching && empresas.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">Nenhuma empresa encontrada; o nome digitado será usado.</div>}
          {empresas.map((e) => (
            <button key={e.id} type="button" className="block w-full px-2 py-1.5 text-left text-sm hover:bg-accent"
              onMouseDown={(ev) => ev.preventDefault()} onClick={() => { onChange({ id: e.id, nome: e.name }); setAberto(false); }}>
              {e.name}{e.cnpj && <span className="text-xs text-muted-foreground"> · {e.cnpj}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const termometroInfo = (t?: string | null) => TERMOMETROS.find((x) => x.key === t);

/** Vários responsáveis: lista de usuários com caixas de seleção. */
function ResponsaveisCampo({ valor, onChange, usuarios }: { valor: string[]; onChange: (v: string[]) => void; usuarios: { user_id: string; name: string }[] }) {
  const nomes = usuarios.filter((u) => valor.includes(u.user_id)).map((u) => u.name);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-start font-normal">
          <Users className="h-4 w-4 mr-2 shrink-0" />
          <span className="truncate">{nomes.length ? nomes.join(", ") : "Escolher responsáveis"}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2 max-h-72 overflow-y-auto">
        {usuarios.map((u) => (
          <label key={u.user_id} className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-accent cursor-pointer">
            <Checkbox checked={valor.includes(u.user_id)} onCheckedChange={(c) => onChange(c ? [...valor, u.user_id] : valor.filter((x) => x !== u.user_id))} />
            {u.name}
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}

const agoraLocal = () => {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setMinutes(0, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

/** Lembretes do projeto: avisam no sino (com pop-up) os envolvidos ou quem for escolhido. */
function LembretesProjeto({ projetoId, envolvidosIds, usuarios }: { projetoId: string; envolvidosIds: string[]; usuarios: { user_id: string; name: string }[] }) {
  const qc = useQueryClient();
  const [novo, setNovo] = useState({ titulo: "", mensagem: "", recorrencia: "unica" as Recorrencia, inicio: agoraLocal(), termina: "", destinatarios: [] as string[] });
  const nomeU = new Map(usuarios.map((u) => [u.user_id, u.name]));
  const lista = useQuery({
    queryKey: ["crm-projeto-lembretes", projetoId],
    queryFn: async () => {
      const { data, error } = await db.from("crm_projeto_lembretes").select("*").eq("projeto_id", projetoId).order("proxima_em");
      if (error) throw error;
      return (data ?? []) as { id: string; titulo: string; mensagem: string | null; recorrencia: Recorrencia; proxima_em: string; termina_em: string | null; destinatarios: string[]; ativo: boolean; envios: number; ultimo_envio: string | null }[];
    },
    retry: false,
  });
  const recarregar = () => qc.invalidateQueries({ queryKey: ["crm-projeto-lembretes", projetoId] });
  const criar = async () => {
    if (!novo.titulo.trim()) { toast.error("Informe o assunto do lembrete."); return; }
    const inicio = new Date(novo.inicio);
    if (Number.isNaN(inicio.getTime())) { toast.error("Data e hora inválidas."); return; }
    if (novo.recorrencia === "unica" && inicio <= new Date()) { toast.error("Escolha uma data futura."); return; }
    const proxima = inicio > new Date() ? inicio : proximoLembrete(inicio, novo.recorrencia) ?? inicio;
    const { error } = await db.from("crm_projeto_lembretes").insert({
      projeto_id: projetoId, titulo: novo.titulo.trim(), mensagem: novo.mensagem.trim() || null, recorrencia: novo.recorrencia,
      proxima_em: proxima.toISOString(), termina_em: novo.termina || null, destinatarios: novo.destinatarios,
    });
    if (error) { toast.error(error.message); return; }
    toast.success("Lembrete criado");
    setNovo({ titulo: "", mensagem: "", recorrencia: "unica", inicio: agoraLocal(), termina: "", destinatarios: [] });
    recarregar();
  };
  const alternar = async (id: string, ativo: boolean) => { const { error } = await db.from("crm_projeto_lembretes").update({ ativo }).eq("id", id); if (error) toast.error(error.message); recarregar(); };
  const remover = async (id: string) => { if (!confirm("Excluir lembrete?")) return; const { error } = await db.from("crm_projeto_lembretes").delete().eq("id", id); if (error) toast.error(error.message); recarregar(); };

  if (lista.error) return <p className="text-xs text-amber-600">Lembretes precisam da migração 0096 no banco.</p>;
  const para = (d: string[]) => (d.length ? d : envolvidosIds).map((u) => nomeU.get(u) ?? "—").join(", ") || "ninguém (defina responsáveis)";
  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-1"><Bell className="h-4 w-4" />Lembretes</Label>
      <div className="grid gap-2 rounded border p-2 md:grid-cols-2">
        <Input placeholder="Assunto (ex.: Cobrar retorno do cliente)" value={novo.titulo} onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} className="md:col-span-2" />
        <Textarea rows={2} placeholder="Mensagem (opcional)" value={novo.mensagem} onChange={(e) => setNovo({ ...novo, mensagem: e.target.value })} className="md:col-span-2" />
        <div>
          <Label className="text-xs">Repetir</Label>
          <Select value={novo.recorrencia} onValueChange={(v) => setNovo({ ...novo, recorrencia: v as Recorrencia })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{RECORRENCIAS.map((r) => <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label className="text-xs">{novo.recorrencia === "unica" ? "Data e hora" : "Primeiro aviso"}</Label><Input type="datetime-local" value={novo.inicio} onChange={(e) => setNovo({ ...novo, inicio: e.target.value })} /></div>
        {novo.recorrencia !== "unica" && <div><Label className="text-xs">Repetir até (opcional)</Label><Input type="date" value={novo.termina} onChange={(e) => setNovo({ ...novo, termina: e.target.value })} /></div>}
        <div className={novo.recorrencia === "unica" ? "md:col-span-2" : ""}>
          <Label className="text-xs">Avisar</Label>
          <ResponsaveisCampo valor={novo.destinatarios} onChange={(d) => setNovo({ ...novo, destinatarios: d })} usuarios={usuarios} />
          <p className="text-[10px] text-muted-foreground mt-0.5">Sem ninguém marcado, avisa todos os envolvidos no projeto.</p>
        </div>
        <Button size="sm" onClick={criar} className="md:col-span-2"><Plus className="h-4 w-4 mr-1" />Criar lembrete</Button>
      </div>
      <div className="space-y-1">
        {(lista.data ?? []).map((l) => (
          <div key={l.id} className={`flex items-start gap-2 rounded border px-2 py-1.5 text-xs ${l.ativo ? "" : "opacity-60"}`}>
            <div className="flex-1 min-w-0">
              <div className="font-medium">{l.titulo} <Badge variant="outline" className="text-[10px] ml-1">{RECORRENCIAS.find((r) => r.key === l.recorrencia)?.label}</Badge></div>
              <div className="text-muted-foreground">
                {l.ativo ? `Próximo aviso: ${quando(l.proxima_em)}` : "Encerrado"}{l.termina_em ? ` · até ${l.termina_em.split("-").reverse().join("/")}` : ""} · {l.envios} enviado(s)
              </div>
              <div className="text-muted-foreground truncate">Para: {para(l.destinatarios)}</div>
            </div>
            <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => alternar(l.id, !l.ativo)}>{l.ativo ? "Pausar" : "Reativar"}</Button>
            <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => remover(l.id)}><Trash2 className="h-3 w-3 text-destructive" /></Button>
          </div>
        ))}
        {!lista.data?.length && <p className="text-xs text-muted-foreground">Nenhum lembrete.</p>}
      </div>
    </div>
  );
}

/** Comentários e anexos de um projeto. */
function ComentariosAnexos({ projetoId, nomeUsuario }: { projetoId: string; nomeUsuario: Map<string, string> }) {
  const qc = useQueryClient();
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const comentarios = useQuery({
    queryKey: ["crm-projeto-comentarios", projetoId],
    queryFn: async () => {
      const { data, error } = await db.from("crm_projeto_comentarios").select("*").eq("projeto_id", projetoId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as { id: string; user_id: string | null; texto: string; created_at: string }[];
    },
    retry: false,
  });
  const anexos = useQuery({
    queryKey: ["crm-projeto-anexos", projetoId],
    queryFn: async () => {
      const { data, error } = await db.from("crm_projeto_anexos").select("*").eq("projeto_id", projetoId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string; path: string; tamanho: number | null; user_id: string | null; created_at: string }[];
    },
    retry: false,
  });
  const comentar = async () => {
    if (!texto.trim()) return;
    const { error } = await db.from("crm_projeto_comentarios").insert({ projeto_id: projetoId, texto: texto.trim() });
    if (error) { toast.error(error.message); return; }
    setTexto("");
    qc.invalidateQueries({ queryKey: ["crm-projeto-comentarios", projetoId] });
  };
  const enviarArquivos = async (files: FileList | null) => {
    if (!files?.length) return;
    setEnviando(true);
    try {
      for (const f of Array.from(files)) {
        if (f.size > 25 * 1024 * 1024) { toast.error(`${f.name}: limite de 25 MB.`); continue; }
        const limpo = f.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_");
        const path = `${projetoId}/${Date.now()}_${limpo}`;
        const up = await supabase.storage.from("crm-projetos").upload(path, f, { contentType: f.type || undefined });
        if (up.error) throw new Error(up.error.message);
        const { error } = await db.from("crm_projeto_anexos").insert({ projeto_id: projetoId, nome: f.name, path, tamanho: f.size, tipo: f.type || null });
        if (error) { await supabase.storage.from("crm-projetos").remove([path]); throw new Error(error.message); }
      }
      toast.success("Anexo(s) enviado(s)");
    } catch (e: any) { toast.error(e?.message ?? "Falha ao enviar o anexo."); }
    finally { setEnviando(false); qc.invalidateQueries({ queryKey: ["crm-projeto-anexos", projetoId] }); }
  };
  const abrir = async (path: string) => {
    const { data, error } = await supabase.storage.from("crm-projetos").createSignedUrl(path, 600);
    if (error || !data) { toast.error(error?.message ?? "Não foi possível abrir."); return; }
    window.open(data.signedUrl, "_blank", "noopener");
  };
  const removerAnexo = async (a: { id: string; path: string }) => {
    if (!confirm("Excluir este anexo?")) return;
    await supabase.storage.from("crm-projetos").remove([a.path]);
    const { error } = await db.from("crm_projeto_anexos").delete().eq("id", a.id);
    if (error) toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["crm-projeto-anexos", projetoId] });
  };
  if (comentarios.error || anexos.error) {
    return <p className="text-xs text-amber-600">Comentários e anexos precisam da migração 0094 no banco.</p>;
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <Label className="flex items-center gap-1"><MessageSquare className="h-4 w-4" />Comentários</Label>
        <Textarea rows={2} value={texto} placeholder="Escreva um comentário" onChange={(e) => setTexto(e.target.value)} />
        <Button size="sm" onClick={comentar} disabled={!texto.trim()}>Comentar</Button>
        <div className="max-h-56 overflow-y-auto space-y-2">
          {(comentarios.data ?? []).map((c) => (
            <div key={c.id} className="rounded border p-2 text-xs">
              <div className="text-muted-foreground">{nomeUsuario.get(c.user_id ?? "") ?? "Usuário"} · {new Date(c.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</div>
              <div className="whitespace-pre-wrap">{c.texto}</div>
            </div>
          ))}
          {!comentarios.data?.length && <p className="text-xs text-muted-foreground">Nenhum comentário.</p>}
        </div>
      </div>
      <div className="space-y-2">
        <Label className="flex items-center gap-1"><Paperclip className="h-4 w-4" />Anexos</Label>
        <Input type="file" multiple disabled={enviando} onChange={(e) => { void enviarArquivos(e.target.files); e.target.value = ""; }} />
        {enviando && <p className="text-xs text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />Enviando…</p>}
        <div className="max-h-56 overflow-y-auto space-y-1">
          {(anexos.data ?? []).map((a) => (
            <div key={a.id} className="flex items-center gap-2 rounded border px-2 py-1 text-xs">
              <button type="button" className="flex-1 truncate text-left underline" onClick={() => abrir(a.path)} title={a.nome}>{a.nome}</button>
              <span className="text-muted-foreground shrink-0">{a.tamanho ? `${Math.ceil(a.tamanho / 1024)} KB` : ""}</span>
              <Button type="button" size="icon" variant="ghost" className="h-6 w-6" onClick={() => abrir(a.path)}><Download className="h-3 w-3" /></Button>
              <Button type="button" size="icon" variant="ghost" className="h-6 w-6" onClick={() => removerAnexo(a)}><Trash2 className="h-3 w-3 text-destructive" /></Button>
            </div>
          ))}
          {!anexos.data?.length && <p className="text-xs text-muted-foreground">Nenhum anexo.</p>}
        </div>
      </div>
    </div>
  );
}

/** CRM › Pós-venda › Projetos: Kanban das oportunidades ganhas, no formato do funil de Oportunidades. */
export function CrmProjetosBoard() {
  const qc = useQueryClient();
  const [filtros, setFiltros] = useState<FiltrosProjeto>(FILTROS_VAZIOS);
  const setF = (p: Partial<FiltrosProjeto>) => setFiltros((f) => ({ ...f, ...p }));
  const [edit, setEdit] = useState<Projeto | null>(null);
  const [novo, setNovo] = useState(false);
  const [form, setForm] = useState<typeof VAZIO>(VAZIO);

  const etapasQ = useQuery({
    queryKey: ["crm-projeto-etapas"],
    queryFn: async () => {
      const { data, error } = await db.from("crm_projeto_etapas").select("*").eq("is_active", true).order("position");
      if (error) throw error;
      return (data ?? []) as Etapa[];
    },
    retry: false,
  });
  const projetosQ = useQuery({
    queryKey: ["crm-projetos"],
    queryFn: async () => {
      const { data, error } = await db.from("crm_projetos").select("*").order("etapa_entered_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Projeto[];
    },
    retry: false,
  });
  const { data: usuarios = [] } = useQuery({
    queryKey: ["crm-projetos-usuarios"],
    queryFn: async () => ((await supabase.from("profiles").select("user_id, name").eq("is_active", true).order("name")).data ?? []) as { user_id: string; name: string }[],
  });
  const nome = useMemo(() => new Map(usuarios.map((u) => [u.user_id, u.name])), [usuarios]);
  const { data: produtos = [] } = useQuery({
    queryKey: ["crm-categories"],
    queryFn: async () => ((await supabase.from("crm_categories").select("*").order("name")).data ?? []) as any[],
  });
  const nomeProduto = useMemo(() => new Map(produtos.map((p: any) => [p.id, p.name as string])), [produtos]);
  const produtoDe = (p: Projeto) => (p.category_id ? nomeProduto.get(p.category_id) : null) ?? p.produto;
  const etapas = etapasQ.data ?? [];
  const recarregar = () => qc.invalidateQueries({ queryKey: ["crm-projetos"] });

  const projetos = useMemo(
    () => filtrarProjetos((projetosQ.data ?? []).map((p) => ({ ...p, produto: produtoDe(p) })), filtros),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projetosQ.data, filtros, nomeProduto],
  );

  const mover = useMutation({
    mutationFn: async ({ id, etapa_id }: { id: string; etapa_id: string }) => {
      const { error } = await db.from("crm_projetos").update({ etapa_id }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { recarregar(); toast.success("Projeto movido"); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível mover."),
  });
  const atualizarStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await db.from("crm_projetos").update({ status, concluido_em: status === "ativo" ? null : new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { recarregar(); toast.success("Projeto atualizado"); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível atualizar."),
  });
  const excluir = useMutation({
    mutationFn: async (id: string) => { const { error } = await db.from("crm_projetos").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { recarregar(); toast.success("Projeto excluído"); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível excluir."),
  });
  const salvar = useMutation({
    mutationFn: async () => {
      if (!form.title.trim()) throw new Error("Informe o nome do projeto.");
      const dados: Record<string, unknown> = {
        title: form.title.trim(), produto: (form.category_id ? nomeProduto.get(form.category_id) : null) ?? null,
        company_id: form.company_id || null, company_name: form.company_name.trim() || null,
        contact_name: form.contact_name.trim() || null, contact_phone: form.contact_phone.trim() || null,
        owner_id: form.owner_id || null, notes: form.notes.trim() || null, etapa_id: form.etapa_id || etapas[0]?.id || null,
      };
      // Colunas da migração 0094: só vão quando preenchidas, para o salvamento funcionar antes dela.
      if (form.category_id) dados.category_id = form.category_id;
      if (form.previsao_entrega) dados.previsao_entrega = form.previsao_entrega;
      if (!edit && !form.termometro) throw new Error("Escolha o termômetro do projeto.");
      if (form.termometro) dados.termometro = form.termometro;
      if (form.responsaveis.length || edit?.responsaveis?.length) dados.responsaveis = form.responsaveis;
      const { error } = edit
        ? await db.from("crm_projetos").update(dados).eq("id", edit.id)
        : await db.from("crm_projetos").insert(dados);
      if (error) throw error;
    },
    onSuccess: () => { recarregar(); setEdit(null); setNovo(false); toast.success("Projeto salvo"); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível salvar."),
  });

  const abrir = (p: Projeto | null) => {
    setEdit(p);
    setNovo(!p);
    setForm(p ? {
      title: p.title, category_id: p.category_id ?? "", company_id: p.company_id ?? "", company_name: p.company_name ?? "",
      contact_name: p.contact_name ?? "", contact_phone: p.contact_phone ?? "", owner_id: p.owner_id ?? "", notes: p.notes ?? "",
      etapa_id: p.etapa_id ?? "", previsao_entrega: p.previsao_entrega ?? "",
      responsaveis: p.responsaveis ?? [], termometro: p.termometro ?? "",
    } : { ...VAZIO, etapa_id: etapas[0]?.id ?? "", category_id: produtos.find((x: any) => /online\s*360/i.test(x.name))?.id ?? "" });
  };

  if (etapasQ.isLoading || projetosQ.isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  if (etapasQ.error || projetosQ.error) {
    return (
      <Card className="border-amber-500"><CardContent className="pt-4 text-sm">
        Os Projetos ainda não estão no banco. Aplique a migração 0091 (crm_projetos) no Lovable.
        <div className="text-xs text-muted-foreground mt-1">{((etapasQ.error || projetosQ.error) as Error)?.message}</div>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="pt-4 flex flex-wrap items-end gap-2">
          <div className="relative">
            <Search className="h-4 w-4 absolute left-2 top-2.5 text-muted-foreground" />
            <Input className="pl-8 w-[220px]" placeholder="Projeto, cliente, contato" value={filtros.busca} onChange={(e) => setF({ busca: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Responsável</Label>
            <Select value={filtros.ownerId || "all"} onValueChange={(v) => setF({ ownerId: v === "all" ? "" : v })}>
              <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="none">Sem responsável</SelectItem>
                {usuarios.map((u) => <SelectItem key={u.user_id} value={u.user_id}>{u.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Termômetro</Label>
            <Select value={filtros.termometro || "all"} onValueChange={(v) => setF({ termometro: v === "all" ? "" : v })}>
              <SelectTrigger className="w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {TERMOMETROS.map((t) => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Produto</Label>
            <Select value={filtros.categoryId || "all"} onValueChange={(v) => setF({ categoryId: v === "all" ? "" : v })}>
              <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {produtos.map((p: any) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Data</Label>
            <Select value={filtros.campoData} onValueChange={(v) => setF({ campoData: v as FiltrosProjeto["campoData"] })}>
              <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="created_at">Criação</SelectItem>
                <SelectItem value="etapa_entered_at">Entrada na etapa</SelectItem>
                <SelectItem value="previsao_entrega">Previsão de entrega</SelectItem>
                <SelectItem value="concluido_em">Conclusão</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label className="text-xs">De</Label><Input type="date" className="w-[150px]" value={filtros.de} onChange={(e) => setF({ de: e.target.value })} /></div>
          <div className="space-y-1"><Label className="text-xs">Até</Label><Input type="date" className="w-[150px]" value={filtros.ate} onChange={(e) => setF({ ate: e.target.value })} /></div>
          <Button size="sm" variant={filtros.mostrarConcluidos ? "default" : "outline"} onClick={() => setF({ mostrarConcluidos: !filtros.mostrarConcluidos })}>
            {filtros.mostrarConcluidos ? "Com concluídos" : "Mostrar concluídos"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setFiltros(FILTROS_VAZIOS)}>Limpar</Button>
          <Button size="sm" className="ml-auto" onClick={() => abrir(null)}><Plus className="h-4 w-4 mr-1" />Novo projeto</Button>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        {projetos.length} projeto(s). Oportunidades do Online 360 que chegam à etapa ganha entram sozinhas em "{etapas[0]?.name ?? "primeira etapa"}".
      </p>

      <div className="grid gap-3 overflow-x-auto" style={{ gridTemplateColumns: `repeat(${etapas.length}, minmax(220px, 1fr))` }}>
        {etapas.map((e) => {
          const lista = projetos.filter((p) => p.etapa_id === e.id);
          const atrasados = lista.filter((p) => foraDoPrazo(p.etapa_entered_at, e.sla_days)).length;
          return (
            <Card key={e.id} className="bg-muted/30">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs flex items-center justify-between gap-1">
                  <span style={{ color: e.color ?? undefined }}>{e.name}</span>
                  <div className="flex items-center gap-1">
                    {atrasados > 0 && <Badge variant="destructive" className="text-[10px]">{atrasados} fora do prazo</Badge>}
                    <Badge variant="secondary" className="text-[10px]">{lista.length}</Badge>
                  </div>
                </CardTitle>
                {e.sla_days > 0 && <p className="text-xs text-muted-foreground">Prazo {e.sla_days}d</p>}
              </CardHeader>
              <CardContent className="p-2 space-y-2 max-h-[480px] overflow-y-auto">
                {lista.map((p) => {
                  const atrasado = foraDoPrazo(p.etapa_entered_at, e.sla_days);
                  return (
                    <div key={p.id}
                      className={`border rounded-md p-2.5 bg-card text-sm space-y-1.5 cursor-pointer hover:border-primary/50 hover:shadow-sm transition ${atrasado ? "border-destructive/60 ring-1 ring-destructive/30" : ""} ${p.status !== "ativo" ? "opacity-60" : ""}`}
                      onClick={() => abrir(p)}>
                      <div className="flex items-start justify-between gap-1">
                        <div className="font-medium leading-tight">{p.title}</div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild onClick={(ev) => ev.stopPropagation()}>
                            <Button type="button" size="icon" variant="ghost" className="h-6 w-6 shrink-0 -mr-1 -mt-0.5"><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-56" onClick={(ev) => ev.stopPropagation()}>
                            <DropdownMenuItem onSelect={() => abrir(p)}><Pencil className="h-4 w-4 mr-2" />Abrir / editar</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {etapas.filter((x) => x.id !== p.etapa_id).map((x) => (
                              <DropdownMenuItem key={x.id} onSelect={() => mover.mutate({ id: p.id, etapa_id: x.id })}>
                                <ArrowRightLeft className="h-4 w-4 mr-2" />Mover para {x.name}
                              </DropdownMenuItem>
                            ))}
                            <DropdownMenuSeparator />
                            {p.status === "ativo" ? (
                              <DropdownMenuItem onSelect={() => atualizarStatus.mutate({ id: p.id, status: "concluido" })}><CheckCircle2 className="h-4 w-4 mr-2" />Concluir projeto</DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => atualizarStatus.mutate({ id: p.id, status: "ativo" })}><CheckCircle2 className="h-4 w-4 mr-2" />Reabrir projeto</DropdownMenuItem>
                            )}
                            <DropdownMenuItem className="text-destructive" onSelect={() => { if (confirm("Excluir projeto?")) excluir.mutate(p.id); }}>
                              <Trash2 className="h-4 w-4 mr-2" />Excluir
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      {(p.company_name || p.contact_name) && <div className="text-xs text-muted-foreground truncate">{p.company_name || p.contact_name}</div>}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 flex-wrap">
                          {termometroInfo(p.termometro) && (
                            <Badge variant="outline" className={`text-[10px] ${termometroInfo(p.termometro)!.cor}`}><Thermometer className="h-3 w-3 mr-0.5" />{termometroInfo(p.termometro)!.label}</Badge>
                          )}
                          {p.produto && <Badge variant="outline" className="text-[10px]">{p.produto}</Badge>}
                          {p.previsao_entrega && <Badge variant="outline" className="text-[10px]">Entrega {p.previsao_entrega.split("-").reverse().join("/")}</Badge>}
                          {p.status === "concluido" && <Badge className="text-[10px]">Concluído</Badge>}
                        </div>
                        <span className={`text-[11px] flex items-center gap-1 ${atrasado ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                          <Clock className="h-3 w-3" /> {diasNaEtapa(p.etapa_entered_at)}d
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] text-muted-foreground truncate" title={envolvidos(p).map((u) => nome.get(u) ?? "—").join(", ")}>
                          {(() => { const e = envolvidos(p); return e.length ? `${nome.get(e[0]) ?? "—"}${e.length > 1 ? ` +${e.length - 1}` : ""}` : "Sem responsável"; })()}
                        </span>
                        {(() => {
                          const prox = proximaEtapa(etapas, p.etapa_id);
                          return prox && p.status === "ativo" ? (
                            <Button type="button" size="sm" variant="ghost" className="h-6 px-1.5 text-[11px]" title={`Avançar para ${prox.name}`}
                              onClick={(ev) => { ev.stopPropagation(); mover.mutate({ id: p.id, etapa_id: prox.id }); }}>
                              Avançar <ArrowRight className="h-3 w-3 ml-0.5" />
                            </Button>
                          ) : null;
                        })()}
                      </div>
                    </div>
                  );
                })}
                {lista.length === 0 && <p className="text-[11px] text-muted-foreground p-2">Vazio</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog open={novo || !!edit} onOpenChange={(o) => { if (!o) { setEdit(null); setNovo(false); } }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{edit ? "Projeto" : "Novo projeto"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="col-span-2"><Label>Projeto</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="col-span-2"><Label>Cliente</Label><ClienteCampo id={form.company_id} nome={form.company_name} onChange={(v) => setForm({ ...form, company_id: v.id, company_name: v.nome })} /></div>
            <div><Label>Contato</Label><Input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} /></div>
            <div><Label>Telefone</Label><Input value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} /></div>
            <div>
              <Label>Produto</Label>
              <Select value={form.category_id || "none"} onValueChange={(v) => setForm({ ...form, category_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem produto</SelectItem>
                  {produtos.filter((x: any) => x.ativo !== false || x.id === form.category_id).map((x: any) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Etapa</Label>
              <Select value={form.etapa_id} onValueChange={(v) => setForm({ ...form, etapa_id: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{etapas.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Termômetro{!edit && " *"}</Label>
              <Select value={form.termometro || "none"} onValueChange={(v) => setForm({ ...form, termometro: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue placeholder="Chance de dar certo" /></SelectTrigger>
                <SelectContent>
                  {!!edit && <SelectItem value="none">Não definido</SelectItem>}
                  {!edit && <SelectItem value="none" disabled>Escolha</SelectItem>}
                  {TERMOMETROS.map((t) => <SelectItem key={t.key} value={t.key}>{t.label} — {t.dica}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><Label>Previsão de entrega</Label><Input type="date" value={form.previsao_entrega} onChange={(e) => setForm({ ...form, previsao_entrega: e.target.value })} /></div>
            <div className="col-span-2">
              <Label>Responsáveis</Label>
              <ResponsaveisCampo valor={form.responsaveis} onChange={(v) => setForm({ ...form, responsaveis: v })} usuarios={usuarios} />
            </div>
            <div>
              <Label>Responsável principal</Label>
              <Select value={form.owner_id || "none"} onValueChange={(v) => setForm({ ...form, owner_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem responsável</SelectItem>
                  {usuarios.map((u) => <SelectItem key={u.user_id} value={u.user_id}>{u.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2"><Label>Anotações</Label><Textarea rows={4} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
            {edit && (
              <p className="col-span-2 text-xs text-muted-foreground">
                {edit.origem === "automatico" ? "Criado automaticamente pela oportunidade ganha" : "Criado manualmente"} em {new Date(edit.created_at).toLocaleDateString("pt-BR")}.
                {" "}Na etapa atual há {diasNaEtapa(edit.etapa_entered_at)} dia(s).
              </p>
            )}
          </div>
          {edit && <div className="border-t pt-3"><LembretesProjeto projetoId={edit.id} envolvidosIds={envolvidos({ owner_id: form.owner_id || null, responsaveis: form.responsaveis })} usuarios={usuarios} /></div>}
          {edit && <div className="border-t pt-3"><ComentariosAnexos projetoId={edit.id} nomeUsuario={nome} /></div>}
          <DialogFooter className="gap-2">
            {edit && (() => {
              const prox = proximaEtapa(etapas, edit.etapa_id);
              return prox && edit.status === "ativo" ? (
                <Button variant="secondary" className="mr-auto" onClick={() => { mover.mutate({ id: edit.id, etapa_id: prox.id }); setEdit(null); }}>
                  Mover para {prox.name} <ArrowRight className="h-4 w-4 ml-1" />
                </Button>
              ) : null;
            })()}
            <Button variant="outline" onClick={() => { setEdit(null); setNovo(false); }}>Cancelar</Button>
            <Button onClick={() => salvar.mutate()} disabled={salvar.isPending}>{salvar.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
