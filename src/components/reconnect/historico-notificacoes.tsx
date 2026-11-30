import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { extrairPlaca } from "@/lib/reconnect";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RotateCw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { enviarNotificacaoReconnect } from "@/lib/reconnect.functions";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import type { TableColumn } from "@/lib/table-columns";

export type LogNotificacao = {
  id: string; sent_at: string; client_name: string; plates: string[] | null; channels: string[] | null;
  template_name: string; sent_by: string; status: string; error_message: string | null;
  recipients?: { nome?: string; canal: string; destino: string; ok: boolean; erro?: string }[] | null;
  client_id?: string;
};
type ModeloReenvio = { id: string; name: string; is_closing_template?: boolean | null };

/** Tira o registro da lista de pendências, mantendo o histórico (status + nota no motivo). */
async function encerrarPendencia(h: LogNotificacao, status: "reenviado" | "resolvido") {
  const nota = `${status === "reenviado" ? "Reenviado com sucesso" : "Marcado como resolvido"} em ${fmt(new Date().toISOString())}`;
  const { error } = await supabase.from("rc_notification_logs")
    .update({ status, error_message: h.error_message ? `${h.error_message} · ${nota}` : nota })
    .eq("id", h.id).select("id").single();
  if (error) throw error;
}

function Reenvio({ h, templates, onDone }: { h: LogNotificacao; templates: ModeloReenvio[]; onDone: () => void }) {
  const enviar = useServerFn(enviarNotificacaoReconnect);
  const qc = useQueryClient();
  const usaveis = templates.filter((t) => !t.is_closing_template);
  const [tplId, setTplId] = useState(() => usaveis.find((t) => t.name === h.template_name)?.id ?? usaveis[0]?.id ?? "");
  const iniciais = (h.channels || []).filter((c): c is "whatsapp" | "email" => c === "whatsapp" || c === "email");
  const [canais, setCanais] = useState<("whatsapp" | "email")[]>(iniciais.length ? iniciais : ["whatsapp", "email"]);
  const [enviando, setEnviando] = useState(false);
  const plates = (h.plates || []).map(String).filter(Boolean);
  const pode = !!h.client_id && plates.length > 0 && !!tplId && canais.length > 0 && !enviando;
  const reenviar = async () => {
    if (!pode) return;
    setEnviando(true);
    try {
      const r: any = await enviar({ data: { clientId: h.client_id!, plates, templateId: tplId, channels: canais } });
      const ok = Array.isArray(r?.channels) && r.channels.length > 0;
      if (ok) {
        await encerrarPendencia(h, "reenviado").catch(() => toast.warning("Reenviado, mas não consegui tirar o registro antigo das pendências."));
        toast.success("Reenvio realizado. O registro antigo saiu das pendências.");
        onDone();
      } else toast.error("Reenvio não enviado. Confira os contatos da empresa.");
    } catch (e: any) {
      toast.error(e?.message || "Falha no reenvio.");
    } finally {
      setEnviando(false);
      qc.invalidateQueries({ queryKey: ["rc-notifications"] });
    }
  };
  const resolver = async () => {
    setEnviando(true);
    try { await encerrarPendencia(h, "resolvido"); toast.success("Marcado como resolvido."); onDone(); }
    catch (e: any) { toast.error(e?.message || "Não foi possível marcar como resolvido."); }
    finally { setEnviando(false); qc.invalidateQueries({ queryKey: ["rc-notifications"] }); }
  };
  const alterna = (c: "whatsapp" | "email") => setCanais((v) => (v.includes(c) ? v.filter((x) => x !== c) : [...v, c]));
  return (
    <div className="space-y-2 rounded-md border p-3">
      <h4 className="text-sm font-medium">Reenviar</h4>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={tplId} onValueChange={setTplId}>
          <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="Modelo" /></SelectTrigger>
          <SelectContent>{usaveis.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
        </Select>
        {(["whatsapp", "email"] as const).map((c) => (
          <label key={c} className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={canais.includes(c)} onChange={() => alterna(c)} />{c === "email" ? "E-mail" : "WhatsApp"}
          </label>
        ))}
        <Button size="sm" onClick={reenviar} disabled={!pode}><RotateCw className="mr-1 h-3.5 w-3.5" />{enviando ? "Reenviando…" : "Reenviar"}</Button>
        <Button size="sm" variant="outline" onClick={resolver} disabled={enviando}>Marcar como resolvido</Button>
      </div>
      <p className="text-xs text-muted-foreground">Envia de novo as mesmas placas para os contatos atuais da empresa. O resultado entra como um novo registro no histórico e este sai das pendências. Use "Marcar como resolvido" quando não for preciso reenviar.</p>
    </div>
  );
}

const normPlaca = (p: string) => (extrairPlaca(p) || String(p)).toUpperCase().replace(/[^A-Z0-9]/g, "");
const placasDe = (h: LogNotificacao) => [...new Set((h.plates || []).map((p) => normPlaca(String(p))))];

function ComunicadosPlaca({ placa, historico, onClose, onAbrir }: { placa: string | null; historico: LogNotificacao[]; onClose: () => void; onAbrir: (h: LogNotificacao) => void }) {
  const envios = placa ? historico.filter((h) => placasDe(h).includes(placa)).sort((a, b) => b.sent_at.localeCompare(a.sent_at)) : [];
  return (
    <Dialog open={!!placa} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Comunicados da placa <span className="font-mono">{placa}</span> ({envios.length})</DialogTitle></DialogHeader>
        <Table>
          <TableHeader><TableRow><TableHead>Quando</TableHead><TableHead>Cliente</TableHead><TableHead>Canais</TableHead><TableHead>Modelo</TableHead><TableHead>Por</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {envios.map((h) => (
              <TableRow key={h.id} className="cursor-pointer" onClick={() => onAbrir(h)}>
                <TableCell className="text-xs whitespace-nowrap">{fmt(h.sent_at)}</TableCell>
                <TableCell className="text-xs">{h.client_name}</TableCell>
                <TableCell className="text-xs">{(h.channels || []).join(", ") || "—"}</TableCell>
                <TableCell className="text-xs">{h.template_name}</TableCell>
                <TableCell className="text-xs">{h.sent_by}</TableCell>
                <TableCell className="text-xs" title={h.error_message || undefined}>{statusDe(h)}</TableCell>
              </TableRow>
            ))}
            {envios.length === 0 && <TableRow><TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">Nenhum comunicado para esta placa.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </DialogContent>
    </Dialog>
  );
}

function DetalheNotificacao({ h, onClose, templates, onPlaca }: { h: LogNotificacao | null; onClose: () => void; templates: ModeloReenvio[]; onPlaca: (p: string) => void }) {
  const placas = h ? [...new Set((h.plates || []).map((p) => extrairPlaca(p) || String(p)))] : [];
  const contatos = h?.recipients || [];
  return (
    <Dialog open={!!h} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        {h && (
          <>
            <DialogHeader><DialogTitle>{h.client_name}</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div><span className="text-muted-foreground">Quando: </span>{fmt(h.sent_at)}</div>
              <div><span className="text-muted-foreground">Por: </span>{h.sent_by}</div>
              <div><span className="text-muted-foreground">Modelo: </span>{h.template_name || "—"}</div>
              <div><span className="text-muted-foreground">Status: </span>{statusDe(h)}</div>
              {h.error_message && <div className="col-span-2 text-destructive break-words">{h.error_message}</div>}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-medium">Placas notificadas ({placas.length})</h4>
                {placas.length > 0 && (
                  <Button size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(placas.join("\n"))}>Copiar placas</Button>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {placas.map((p) => <Badge key={p} variant="outline" className="font-mono cursor-pointer hover:bg-muted" title="Ver comunicados desta placa" onClick={() => onPlaca(normPlaca(p))}>{p}</Badge>)}
                {placas.length === 0 && <span className="text-xs text-muted-foreground">Nenhuma placa.</span>}
              </div>
            </div>
            <div className="space-y-2">
              <h4 className="text-sm font-medium">Contatos notificados ({contatos.length})</h4>
              {contatos.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {h.status === "error" ? "Nenhum contato recebeu este envio." : "Contatos não registrados (envio anterior a esta atualização)."}
                </p>
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Contato</TableHead><TableHead>Canal</TableHead><TableHead>Destino</TableHead><TableHead>Resultado</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {contatos.map((c, i) => (
                      <TableRow key={i}>
                        <TableCell className="text-xs">{c.nome || "—"}</TableCell>
                        <TableCell className="text-xs">{c.canal === "email" ? "E-mail" : "WhatsApp"}</TableCell>
                        <TableCell className="text-xs break-all">{c.destino}</TableCell>
                        <TableCell className="text-xs">{c.ok ? <Badge variant="outline">Enviado</Badge> : <Badge variant="destructive" title={c.erro}>Falhou</Badge>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
            {naoEnviado(h) && <Reenvio key={h.id} h={h} templates={templates} onDone={onClose} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
const STATUS: Record<string, string> = { success: "Enviado", partial: "Parcial", error: "Não enviado", reenviado: "Reenviado", resolvido: "Resolvido" };
const statusDe = (h: LogNotificacao) => STATUS[h.status] ?? h.status;
const naoEnviado = (h: LogNotificacao) => h.status === "error" || h.status === "partial";

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Busca geral: placa, empresa, contato (nome/telefone/e-mail), data, modelo, operador, canal, status e motivo. */
function combinaBusca(h: LogNotificacao, texto: string): boolean {
  const partes = [
    h.client_name, fmt(h.sent_at), h.template_name, h.sent_by, statusDe(h), h.error_message || "",
    ...(h.plates || []).map(String), ...(h.channels || []),
    ...(h.recipients || []).flatMap((c) => [c.nome || "", c.destino, c.canal === "email" ? "e-mail" : "whatsapp"]),
  ];
  const alvo = semAcento(partes.join(" | "));
  if (alvo.includes(texto)) return true;
  const compacto = texto.replace(/[^a-z0-9]/g, "");
  return compacto.length > 0 && alvo.replace(/[^a-z0-9]/g, "").includes(compacto);
}

const COLUNAS: TableColumn<LogNotificacao>[] = [
  { id: "quando", label: "Quando", value: (h) => fmt(h.sent_at) },
  { id: "cliente", label: "Cliente", value: (h) => h.client_name },
  { id: "placas", label: "Placas", value: (h) => (h.plates || []).length },
  { id: "lista_placas", label: "Lista de placas", value: (h) => (h.plates || []).join(", "), defaultHidden: true },
  { id: "canais", label: "Canais", value: (h) => (h.channels || []).join(", ") },
  { id: "modelo", label: "Modelo", value: (h) => h.template_name },
  { id: "por", label: "Por", value: (h) => h.sent_by },
  { id: "status", label: "Status", value: statusDe },
  { id: "motivo", label: "Motivo / falha", value: (h) => h.error_message || "" },
];

const TAMANHOS = ["50", "100", "todos"] as const;

/** Histórico do Reconnect: páginas de 50/100/todos, filtro por coluna e atalho "Não enviados". */
export function HistoricoNotificacoes({ historico, templates = [] }: { historico: LogNotificacao[]; templates?: ModeloReenvio[] }) {
  const [soFalhas, setSoFalhas] = useState(false);
  const [tamanho, setTamanho] = useState<(typeof TAMANHOS)[number]>("50");
  const [pagina, setPagina] = useState(0);
  const [aberto, setAberto] = useState<LogNotificacao | null>(null);
  const [busca, setBusca] = useState("");
  const [placaAberta, setPlacaAberta] = useState<string | null>(null);
  const termo = busca.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const textoBusca = semAcento(busca.trim());
  const base = useMemo(() => {
    let r = soFalhas ? historico.filter(naoEnviado) : historico;
    if (textoBusca) r = r.filter((h) => combinaBusca(h, textoBusca));
    return r;
  }, [historico, soFalhas, textoBusca]);
  const placasEncontradas = useMemo(
    () => (termo ? [...new Set(historico.flatMap(placasDe).filter((p) => p.includes(termo)))].sort().slice(0, 20) : []),
    [historico, termo],
  );
  const tabela = useTableColumns("reconnect-historico", COLUNAS, base);
  const linhas = tabela.filteredRows;
  const porPagina = tamanho === "todos" ? Math.max(linhas.length, 1) : Number(tamanho);
  const totalPaginas = Math.max(1, Math.ceil(linhas.length / porPagina));
  useEffect(() => { setPagina(0); }, [soFalhas, tamanho, tabela.filters, termo]);
  const p = Math.min(pagina, totalPaginas - 1);
  const visiveis = linhas.slice(p * porPagina, p * porPagina + porPagina);
  const falhas = historico.filter(naoEnviado).length;

  const celula = (h: LogNotificacao, id: string) => {
    switch (id) {
      case "quando": return <TableCell key={id} className="text-xs whitespace-nowrap">{fmt(h.sent_at)}</TableCell>;
      case "cliente": return <TableCell key={id} className="text-xs">{h.client_name}</TableCell>;
      case "placas": return <TableCell key={id} className="text-xs" title={(h.plates || []).join(", ")}>{(h.plates || []).length}</TableCell>;
      case "lista_placas": return <TableCell key={id} className="text-xs max-w-[260px] truncate" title={(h.plates || []).join(", ")}>{(h.plates || []).join(", ")}</TableCell>;
      case "canais": return <TableCell key={id} className="text-xs">{(h.channels || []).join(", ") || "—"}</TableCell>;
      case "modelo": return <TableCell key={id} className="text-xs">{h.template_name}</TableCell>;
      case "por": return <TableCell key={id} className="text-xs">{h.sent_by}</TableCell>;
      case "status":
        return (
          <TableCell key={id} className="text-xs">
            {h.status === "error" ? <Badge variant="destructive">Não enviado</Badge> : h.status === "partial" ? <Badge variant="secondary">Parcial</Badge> : h.status === "reenviado" || h.status === "resolvido" ? <Badge variant="secondary">{statusDe(h)}</Badge> : <Badge variant="outline">Enviado</Badge>}
          </TableCell>
        );
      case "motivo": return <TableCell key={id} className="text-xs max-w-[320px] text-muted-foreground break-words">{h.error_message || "—"}</TableCell>;
      default: return null;
    }
  };

  return (
    <Card>
      <DetalheNotificacao h={aberto} onClose={() => setAberto(null)} templates={templates} onPlaca={(p) => { setAberto(null); setPlacaAberta(p); }} />
      <ComunicadosPlaca placa={placaAberta} historico={historico} onClose={() => setPlacaAberta(null)} onAbrir={(h) => { setPlacaAberta(null); setAberto(h); }} />
      <CardHeader className="pb-2"><CardTitle className="text-sm">Histórico de notificações</CardTitle></CardHeader>
      <div className="px-4 pb-2">
        <TableToolbar state={tabela} fileName="reconnect-historico-notificacoes" count={linhas.length}>
          <Button size="sm" variant={soFalhas ? "default" : "outline"} onClick={() => setSoFalhas((x) => !x)}>
            Não enviados ({falhas})
          </Button>
        </TableToolbar>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar placa, empresa, contato, data…" aria-label="Buscar no histórico" className="h-8 w-72 pl-7 text-xs" />
          </div>
          {placasEncontradas.map((p) => (
            <Button key={p} size="sm" variant="outline" className="h-7 font-mono text-xs" title="Ver comunicados desta placa" onClick={() => setPlacaAberta(p)}>{p}</Button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {tabela.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visiveis.map((h) => <TableRow key={h.id} className="cursor-pointer" title="Ver contatos e placas notificados" onClick={() => setAberto(h)}>{tabela.visibleColumns.map((c) => celula(h, c.id))}</TableRow>)}
            {visiveis.length === 0 && (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length} className="py-6 text-center text-xs text-muted-foreground">Nenhum registro com esses filtros.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t px-4 py-2 text-xs text-muted-foreground">
        <span>Exibir</span>
        <Select value={tamanho} onValueChange={(v) => setTamanho(v as (typeof TAMANHOS)[number])}>
          <SelectTrigger className="h-7 w-[90px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="50">50</SelectItem>
            <SelectItem value="100">100</SelectItem>
            <SelectItem value="todos">Todos</SelectItem>
          </SelectContent>
        </Select>
        <span>
          {linhas.length ? `${p * porPagina + 1}–${Math.min(linhas.length, (p + 1) * porPagina)} de ${linhas.length}` : "0 de 0"}
        </span>
        <Button size="icon" variant="ghost" className="h-7 w-7" disabled={p === 0} onClick={() => setPagina(p - 1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span>Página {p + 1} de {totalPaginas}</span>
        <Button size="icon" variant="ghost" className="h-7 w-7" disabled={p >= totalPaginas - 1} onClick={() => setPagina(p + 1)}><ChevronRight className="h-4 w-4" /></Button>
      </div>
    </Card>
  );
}
