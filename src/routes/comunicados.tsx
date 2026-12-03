import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Bell, Check, Clock, Download, Eye, FileText, Loader2, Megaphone, Paperclip, Pencil, Plus, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { MD_CLASS } from "@/components/gamificacao/gamif-data";
import {
  eParaUsuario,
  nomeArquivoSeguro,
  prazoVencido,
  resumoCiencia,
  situacaoDoUsuario,
  type Comunicado,
  type Destino,
} from "@/lib/comunicados";
import { CHAVE_COMUNICADOS, linkAnexo, useAcoesLeitura, useComunicados, useLeituras, useMeusSetores } from "@/components/comunicados/dados";

const db = supabase as any;

type Busca = { id?: string };

export const Route = createFileRoute("/comunicados")({
  validateSearch: (s: Record<string, unknown>): Busca => ({ id: typeof s.id === "string" ? s.id : undefined }),
  head: () => ({ meta: [{ title: "Comunicados internos | Gestão Online" }] }),
  component: ComunicadosPage,
});

function ComunicadosPage() {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading || !isAuthenticated) return null;
  return (
    <AppLayout>
      <ComunicadosConteudo />
    </AppLayout>
  );
}

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
const fmtData = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");

function ComunicadosConteudo() {
  const { user, hasRole } = useAuth();
  const gestor = hasRole("admin") || hasRole("gestor");
  const navigate = useNavigate({ from: "/comunicados" });
  const { id: selecionadoId } = useSearch({ from: "/comunicados" });
  const { data: lista = [], isLoading } = useComunicados();
  const { data: leituras = [] } = useLeituras();
  const { data: meusSetores = [] } = useMeusSetores();
  const { abrir } = useAcoesLeitura();
  const [filtro, setFiltro] = useState<"pendentes" | "todos" | "arquivados">("pendentes");
  const [editando, setEditando] = useState<Comunicado | "novo" | null>(null);

  const uid = user?.id || "";
  const paraMim = (c: Comunicado) => eParaUsuario(c, uid, meusSetores);
  const visiveis = useMemo(() => {
    return lista.filter((c) => {
      if (filtro === "arquivados") return c.arquivado;
      if (c.arquivado) return false;
      if (filtro === "pendentes") return paraMim(c) && situacaoDoUsuario(c, uid, leituras) !== "ciente";
      return gestor || paraMim(c);
    });
  }, [lista, leituras, filtro, uid, meusSetores, gestor]);
  const pendentes = lista.filter((c) => !c.arquivado && paraMim(c) && situacaoDoUsuario(c, uid, leituras) !== "ciente").length;

  // Sem pendentes, abre direto em "Todos".
  useEffect(() => {
    if (!isLoading && filtro === "pendentes" && pendentes === 0 && lista.length > 0) setFiltro("todos");
  }, [isLoading, pendentes, lista.length]);

  const selecionado = lista.find((c) => c.id === selecionadoId) || null;
  useEffect(() => {
    if (selecionado && paraMim(selecionado)) abrir(selecionado, leituras).catch(() => {});
  }, [selecionado?.id, selecionado?.versao]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
            <Megaphone className="h-6 w-6" /> Comunicados internos
          </h1>
          <p className="text-sm text-muted-foreground">Avisos da gestão para a equipe. Leia e confirme que está ciente.</p>
        </div>
        {gestor && (
          <Button onClick={() => setEditando("novo")}>
            <Plus className="mr-2 h-4 w-4" /> Novo comunicado
          </Button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <div className="space-y-3 rounded-lg border bg-card p-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["pendentes", `Pendentes${pendentes ? ` ${pendentes}` : ""}`],
                ["todos", "Todos"],
                ["arquivados", "Arquivados"],
              ] as const
            ).map(([k, rot]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFiltro(k)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium",
                  filtro === k
                    ? k === "pendentes" && pendentes
                      ? "bg-red-600 text-white"
                      : "bg-foreground text-background"
                    : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {rot}
              </button>
            ))}
          </div>
          {isLoading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Carregando…</div>
          ) : visiveis.length === 0 ? (
            <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
              {filtro === "pendentes" ? "Nenhum comunicado pendente. Tudo em dia." : "Nenhum comunicado aqui."}
            </div>
          ) : (
            <div className="space-y-2">
              {visiveis.map((c) => {
                const sit = paraMim(c) ? situacaoDoUsuario(c, uid, leituras) : null;
                const ativo = c.id === selecionadoId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => navigate({ search: { id: c.id } })}
                    className={cn(
                      "w-full rounded-md border p-2.5 text-left transition-colors hover:bg-muted/50",
                      ativo && "border-primary bg-primary/5",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={cn("text-sm", sit !== "ciente" && sit ? "font-semibold" : "font-medium")}>{c.titulo}</span>
                      {sit === "ciente" ? (
                        <span className="flex shrink-0 items-center gap-1 text-[11px] text-green-700 dark:text-green-400">
                          <Check className="h-3 w-3" /> ciente
                        </span>
                      ) : sit ? (
                        <span className="shrink-0 text-[11px] font-medium text-red-600">ciência pendente</span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span>{fmt(c.atualizado_em || c.created_at)}</span>
                      {c.versao > 1 && <span>· versão {c.versao}</span>}
                      {c.prazo && (
                        <span className={cn(prazoVencido(c.prazo) && sit !== "ciente" && "text-red-600")}>· prazo {fmtData(c.prazo)}</span>
                      )}
                      {c.anexos?.length > 0 && (
                        <span className="flex items-center gap-0.5">
                          · <Paperclip className="h-3 w-3" /> {c.anexos.length}
                        </span>
                      )}
                      {c.exige_ao_entrar && <span>· obrigatório</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-4">
          {selecionado ? (
            <>
              <DetalheComunicado c={selecionado} paraMim={paraMim(selecionado)} gestor={gestor} onEditar={() => setEditando(selecionado)} />
              {gestor && <PainelCiencia c={selecionado} />}
            </>
          ) : (
            <div className="flex h-full min-h-[200px] items-center justify-center rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              Escolha um comunicado na lista.
            </div>
          )}
        </div>
      </div>

      {editando && (
        <EditorComunicado
          comunicado={editando === "novo" ? null : editando}
          onFechar={() => setEditando(null)}
          onSalvo={(id) => {
            setEditando(null);
            navigate({ search: { id } });
          }}
        />
      )}
    </div>
  );
}

function Anexos({ c }: { c: Comunicado }) {
  if (!c.anexos?.length) return null;
  return (
    <div className="space-y-1.5">
      {c.anexos.map((a) => (
        <button
          key={a.path}
          type="button"
          onClick={async () => {
            const url = await linkAnexo(a.path);
            if (url) window.open(url, "_blank", "noopener");
            else toast.error("Não foi possível abrir o anexo.");
          }}
          className="flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm hover:bg-muted/50"
        >
          <FileText className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{a.nome}</span>
          <Download className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
}

function DetalheComunicado({ c, paraMim, gestor, onEditar }: { c: Comunicado; paraMim: boolean; gestor: boolean; onEditar: () => void }) {
  const { user } = useAuth();
  const { data: leituras = [] } = useLeituras();
  const { ciente, invalidar } = useAcoesLeitura();
  const [salvando, setSalvando] = useState(false);
  const sit = paraMim ? situacaoDoUsuario(c, user?.id || "", leituras) : null;
  const minha = leituras.find((l) => l.comunicado_id === c.id && l.user_id === user?.id && l.versao === c.versao);

  const arquivar = async (v: boolean) => {
    const { error } = await db.from("comunicados").update({ arquivado: v }).eq("id", c.id);
    if (error) toast.error(error.message);
    else {
      toast.success(v ? "Comunicado arquivado" : "Comunicado reativado");
      invalidar();
    }
  };

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{c.titulo}</h2>
          <p className="text-xs text-muted-foreground">
            {fmt(c.created_at)}
            {c.versao > 1 && ` · versão ${c.versao}, atualizada ${fmt(c.atualizado_em)}`}
            {c.prazo && ` · prazo de ciência ${fmtData(c.prazo)}`}
          </p>
        </div>
        {gestor && (
          <div className="flex gap-1">
            <Button size="sm" variant="outline" onClick={onEditar}>
              <Pencil className="mr-1 h-3.5 w-3.5" /> Editar
            </Button>
            <Button size="sm" variant="ghost" onClick={() => arquivar(!c.arquivado)} title={c.arquivado ? "Reativar" : "Arquivar"}>
              {c.arquivado ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
            </Button>
          </div>
        )}
      </div>
      <div className={MD_CLASS}>
        <ReactMarkdown>{c.corpo || ""}</ReactMarkdown>
      </div>
      <Anexos c={c} />
      {paraMim &&
        (sit === "ciente" ? (
          <div className="flex items-center gap-2 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950/40 dark:text-green-300">
            <Check className="h-4 w-4" /> Você confirmou ciência em {fmt(minha?.ciente_em)}.
          </div>
        ) : (
          <Button
            className="w-full"
            disabled={salvando}
            onClick={async () => {
              setSalvando(true);
              try {
                await ciente(c);
                toast.success("Ciência registrada");
              } catch (e: any) {
                toast.error(e?.message || "Não foi possível registrar.");
              } finally {
                setSalvando(false);
              }
            }}
          >
            {salvando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />} Li e estou ciente
          </Button>
        ))}
    </div>
  );
}

function usePessoas() {
  return useQuery({
    queryKey: [...CHAVE_COMUNICADOS, "pessoas"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [{ data: perfis }, { data: atrib }, { data: setores }] = await Promise.all([
        supabase.from("profiles").select("user_id, name, is_active").order("name"),
        supabase.from("user_sector_assignments").select("user_id, sector_id"),
        supabase.from("sectors").select("id, name").eq("is_active", true).order("name"),
      ]);
      const porUser = new Map<string, string[]>();
      for (const a of (atrib as any[]) || []) porUser.set(a.user_id, [...(porUser.get(a.user_id) || []), a.sector_id]);
      const pessoas = ((perfis as any[]) || [])
        .filter((p) => p.user_id && p.name && p.is_active !== false)
        .map((p) => ({ userId: p.user_id as string, nome: p.name as string, setores: porUser.get(p.user_id) || [] }));
      return { pessoas, setores: ((setores as any[]) || []) as Array<{ id: string; name: string }> };
    },
  });
}

function PainelCiencia({ c }: { c: Comunicado }) {
  const { data } = usePessoas();
  const { data: leituras = [] } = useLeituras();
  const [lembrando, setLembrando] = useState(false);
  if (!data) return null;
  const r = resumoCiencia(c, data.pessoas, leituras);
  const pct = r.total ? Math.round((r.cientes / r.total) * 100) : 0;

  const lembrar = async () => {
    const pend = r.pessoas.filter((p) => p.situacao !== "ciente");
    if (!pend.length) return;
    setLembrando(true);
    const { error } = await (supabase as any).from("notifications").insert(
      pend.map((p) => ({
        user_id: p.userId,
        type: "comunicado",
        title: "Comunicado aguardando sua ciência",
        message: c.titulo,
        metadata: { comunicado_id: c.id, link: `/comunicados?id=${c.id}` },
        show_as_popup: true,
      })),
    );
    setLembrando(false);
    if (error) toast.error(error.message);
    else toast.success(`Lembrete enviado para ${pend.length} pessoa(s)`);
  };

  const exportar = async () => {
    const XLSX: any = await import("@/vendor/xlsx/xlsx.mjs");
    const ws = XLSX.utils.json_to_sheet(
      r.pessoas.map((p) => ({
        Pessoa: p.nome,
        Situação: p.situacao === "ciente" ? "Ciente" : p.situacao === "abriu" ? "Abriu, sem ciência" : "Não leu",
        Quando: p.quando ? new Date(p.quando).toLocaleString("pt-BR") : "",
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Ciência");
    XLSX.writeFile(wb, `ciencia-${nomeArquivoSeguro(c.titulo)}-v${c.versao}.xlsx`);
  };

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Ciência da equipe</span>
        <span className="text-sm text-muted-foreground">
          {r.cientes} de {r.total}
        </span>
      </div>
      <div className="h-2 rounded-full bg-muted">
        <div className="h-2 rounded-full bg-green-600" style={{ width: `${pct}%` }} />
      </div>
      <div className="grid gap-1 text-sm sm:grid-cols-2">
        {r.pessoas.map((p) => (
          <div key={p.userId} className="flex items-center gap-1.5">
            {p.situacao === "ciente" ? (
              <Check className="h-3.5 w-3.5 text-green-600" />
            ) : p.situacao === "abriu" ? (
              <Eye className="h-3.5 w-3.5 text-amber-600" />
            ) : (
              <Clock className="h-3.5 w-3.5 text-red-600" />
            )}
            <span className="truncate">{p.nome}</span>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">
              {p.situacao === "ciente" ? fmt(p.quando) : p.situacao === "abriu" ? "abriu" : "não leu"}
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={lembrar} disabled={lembrando || r.cientes === r.total}>
          <Bell className="mr-1 h-3.5 w-3.5" /> Lembrar pendentes
        </Button>
        <Button size="sm" variant="outline" onClick={exportar}>
          <Download className="mr-1 h-3.5 w-3.5" /> Exportar
        </Button>
      </div>
    </div>
  );
}

function EditorComunicado({
  comunicado,
  onFechar,
  onSalvo,
}: {
  comunicado: Comunicado | null;
  onFechar: () => void;
  onSalvo: (id: string) => void;
}) {
  const { data } = usePessoas();
  const { invalidar } = useAcoesLeitura();
  const [titulo, setTitulo] = useState(comunicado?.titulo || "");
  const [corpo, setCorpo] = useState(comunicado?.corpo || "");
  const [destino, setDestino] = useState<Destino>(comunicado?.destino || "todos");
  const [setores, setSetores] = useState<string[]>(comunicado?.destino_setores || []);
  const [usuarios, setUsuarios] = useState<string[]>(comunicado?.destino_usuarios || []);
  const [prazo, setPrazo] = useState(comunicado?.prazo || "");
  const [exige, setExige] = useState(comunicado?.exige_ao_entrar || false);
  const [anexos, setAnexos] = useState(comunicado?.anexos || []);
  const [novos, setNovos] = useState<File[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [buscaPessoa, setBuscaPessoa] = useState("");

  const salvar = async () => {
    if (!titulo.trim()) return toast.error("Dê um título ao comunicado.");
    if (destino === "setores" && !setores.length) return toast.error("Escolha ao menos um setor.");
    if (destino === "usuarios" && !usuarios.length) return toast.error("Escolha ao menos uma pessoa.");
    setSalvando(true);
    try {
      const id = comunicado?.id || crypto.randomUUID();
      const enviados = [...anexos];
      for (const f of novos) {
        if (f.size > 20 * 1024 * 1024) throw new Error(`${f.name}: arquivo acima de 20 MB.`);
        const path = `${id}/${Date.now()}-${nomeArquivoSeguro(f.name)}`;
        const { error } = await supabase.storage.from("comunicados").upload(path, f, { contentType: f.type || undefined });
        if (error) throw error;
        enviados.push({ path, nome: f.name, tamanho: f.size });
      }
      const linha = {
        titulo: titulo.trim(),
        corpo,
        anexos: enviados,
        destino,
        destino_setores: destino === "setores" ? setores : [],
        destino_usuarios: destino === "usuarios" ? usuarios : [],
        prazo: prazo || null,
        exige_ao_entrar: exige,
      };
      const { error } = comunicado
        ? await db.from("comunicados").update(linha).eq("id", id)
        : await db.from("comunicados").insert({ id, ...linha });
      if (error) throw error;
      toast.success(comunicado ? "Comunicado atualizado" : "Comunicado publicado");
      invalidar();
      onSalvo(id);
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  const mudaTexto =
    !!comunicado && (titulo !== comunicado.titulo || corpo !== comunicado.corpo || novos.length > 0 || anexos.length !== comunicado.anexos.length);
  const pessoasFiltradas = (data?.pessoas || []).filter((p) => p.nome.toLowerCase().includes(buscaPessoa.toLowerCase()));

  return (
    <Dialog open onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{comunicado ? "Editar comunicado" : "Novo comunicado"}</DialogTitle>
          <DialogDescription>Os destinatários recebem um aviso no sistema e precisam confirmar que estão cientes.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Título</Label>
            <Input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Novo horário de plantão" maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label>Texto</Label>
            <Textarea rows={8} value={corpo} onChange={(e) => setCorpo(e.target.value)} placeholder="Escreva o comunicado. Use **negrito** e listas com - no começo da linha." />
          </div>
          <div className="space-y-1.5">
            <Label>Anexos</Label>
            <div className="space-y-1">
              {anexos.map((a) => (
                <div key={a.path} className="flex items-center gap-2 rounded border px-2 py-1 text-sm">
                  <FileText className="h-4 w-4" />
                  <span className="flex-1 truncate">{a.nome}</span>
                  <button type="button" onClick={() => setAnexos(anexos.filter((x) => x.path !== a.path))} aria-label="Remover anexo">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {novos.map((f, i) => (
                <div key={i} className="flex items-center gap-2 rounded border border-dashed px-2 py-1 text-sm">
                  <Paperclip className="h-4 w-4" />
                  <span className="flex-1 truncate">{f.name}</span>
                  <button type="button" onClick={() => setNovos(novos.filter((_, j) => j !== i))} aria-label="Remover arquivo">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <Input type="file" multiple onChange={(e) => setNovos([...novos, ...Array.from(e.target.files || [])])} />
          </div>

          <div className="space-y-2">
            <Label>Para quem</Label>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["todos", "Toda a equipe"],
                  ["setores", "Setores"],
                  ["usuarios", "Pessoas"],
                ] as const
              ).map(([k, rot]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDestino(k)}
                  className={cn(
                    "rounded-md border px-3 py-1 text-sm",
                    destino === k ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted",
                  )}
                >
                  {rot}
                </button>
              ))}
            </div>
            {destino === "setores" && (
              <div className="grid gap-1 rounded-md border p-2 sm:grid-cols-2">
                {(data?.setores || []).map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={setores.includes(s.id)}
                      onCheckedChange={(v) => setSetores(v ? [...setores, s.id] : setores.filter((x) => x !== s.id))}
                    />
                    {s.name}
                  </label>
                ))}
              </div>
            )}
            {destino === "usuarios" && (
              <div className="space-y-2 rounded-md border p-2">
                <Input value={buscaPessoa} onChange={(e) => setBuscaPessoa(e.target.value)} placeholder="Buscar pessoa" className="h-8" />
                <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
                  {pessoasFiltradas.map((p) => (
                    <label key={p.userId} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={usuarios.includes(p.userId)}
                        onCheckedChange={(v) => setUsuarios(v ? [...usuarios, p.userId] : usuarios.filter((x) => x !== p.userId))}
                      />
                      {p.nome}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Prazo de ciência (opcional)</Label>
              <Input type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
            </div>
            <label className="flex items-start gap-3 rounded-md border p-3">
              <Switch checked={exige} onCheckedChange={setExige} />
              <span className="text-sm">
                <span className="font-medium">Exigir ciência ao entrar</span>
                <span className="block text-xs text-muted-foreground">Quem não confirmou vê o comunicado assim que abre o sistema.</span>
              </span>
            </label>
          </div>
          {mudaTexto && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Mudar título, texto ou anexos cria a versão {(comunicado?.versao || 1) + 1}: todos precisam confirmar ciência de novo.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {comunicado ? "Salvar" : "Publicar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
