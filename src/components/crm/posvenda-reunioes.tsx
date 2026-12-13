import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ExternalLink, Link2, Loader2, RefreshCw, Video, EyeOff, Search, KeyRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { pendenciasAbertas, type Pendencia } from "@/lib/posvenda-reunioes";
import {
  importarReunioesAgora, salvarChaveGoogleReunioes, salvarConfigReunioesTldv, statusReunioesTldv, vincularReuniaoManual,
} from "@/lib/posvenda-reunioes.functions";

const db = supabase as any;

export type Reuniao = {
  id: string;
  titulo: string;
  realizada_em: string | null;
  drive_url: string | null;
  participantes: string[];
  resumo: string | null;
  pendencias: Pendencia[];
  carteira_id: string | null;
  status: "vinculada" | "a_vincular" | "ignorada";
  vinculo: string | null;
  vinculo_detalhe: string | null;
  analise_erro: string | null;
  created_at: string;
};

type ClienteMin = { id: string; nome: string; documento: string };

const CAMPOS = "id, titulo, realizada_em, drive_url, participantes, resumo, pendencias, carteira_id, status, vinculo, vinculo_detalhe, analise_erro, created_at";
const VINCULO_LABEL: Record<string, string> = { email: "pelo e-mail", dominio: "pelo domínio do e-mail", nome: "pelo nome no título", manual: "manual" };

const dataHora = (s: string | null) => (s ? new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");

/** Pendências com caixinha de feita (grava na própria reunião). */
function ListaPendencias({ reuniao, onMudou }: { reuniao: Reuniao; onMudou: () => void }) {
  const [salvando, setSalvando] = useState(false);
  const marcar = async (i: number, feita: boolean) => {
    setSalvando(true);
    const novas = reuniao.pendencias.map((p, j) => (j === i ? { ...p, feita } : p));
    const { error } = await db.from("crm_posvenda_reunioes").update({ pendencias: novas }).eq("id", reuniao.id);
    setSalvando(false);
    if (error) return toast.error(error.message);
    onMudou();
  };
  if (!reuniao.pendencias?.length) return <p className="text-xs text-muted-foreground">Nenhuma pendência identificada.</p>;
  return (
    <div className="space-y-1">
      {reuniao.pendencias.map((p, i) => (
        <label key={i} className="flex items-start gap-2 text-sm">
          <Checkbox checked={p.feita} disabled={salvando} onCheckedChange={(v) => marcar(i, v === true)} className="mt-0.5" />
          <span className={p.feita ? "line-through text-muted-foreground" : ""}>
            {p.texto}
            {(p.responsavel || p.prazo) && (
              <span className="text-xs text-muted-foreground"> · {[p.responsavel, p.prazo ? p.prazo.split("-").reverse().join("/") : null].filter(Boolean).join(" · ")}</span>
            )}
          </span>
        </label>
      ))}
    </div>
  );
}

function CartaoReuniao({ r, nomeCliente, onMudou, acoes }: { r: Reuniao; nomeCliente?: string | null; onMudou: () => void; acoes?: React.ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const abertas = pendenciasAbertas(r.pendencias);
  return (
    <div className="rounded-md border p-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-medium flex items-center gap-1"><Video className="h-4 w-4 shrink-0" /><span className="truncate">{r.titulo}</span></div>
          <div className="text-xs text-muted-foreground">
            {dataHora(r.realizada_em)}
            {nomeCliente ? ` · ${nomeCliente}` : ""}
            {r.vinculo ? ` · ligada ${VINCULO_LABEL[r.vinculo] ?? r.vinculo}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {abertas > 0 ? <Badge variant="destructive">{abertas} pendente{abertas > 1 ? "s" : ""}</Badge> : r.pendencias?.length ? <Badge variant="secondary">pendências ok</Badge> : null}
          {r.drive_url && (
            <Button size="sm" variant="ghost" asChild><a href={r.drive_url} target="_blank" rel="noopener noreferrer" title="Abrir no Drive"><ExternalLink className="h-4 w-4" /></a></Button>
          )}
          {acoes}
        </div>
      </div>
      {r.resumo && <p className={aberto ? "" : "line-clamp-3"}>{r.resumo}</p>}
      {r.resumo && r.resumo.length > 240 && <button className="text-xs underline" onClick={() => setAberto(!aberto)}>{aberto ? "ver menos" : "ver mais"}</button>}
      <ListaPendencias reuniao={r} onMudou={onMudou} />
      {r.status === "a_vincular" && r.vinculo_detalhe && <p className="text-xs text-muted-foreground">Por que não ligou: {r.vinculo_detalhe}</p>}
      {r.analise_erro && <p className="text-xs text-amber-600">{r.analise_erro}</p>}
    </div>
  );
}

/** Seção dentro da ficha do cliente (pastinha do cliente no pós-venda). */
export function ReunioesDoCliente({ carteiraId }: { carteiraId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["posvenda-reunioes-cliente", carteiraId],
    queryFn: async () => {
      const { data, error } = await db.from("crm_posvenda_reunioes").select(CAMPOS).eq("carteira_id", carteiraId).neq("status", "ignorada").order("realizada_em", { ascending: false }).limit(50);
      if (error) throw error;
      return (data ?? []) as Reuniao[];
    },
  });
  const mudou = () => qc.invalidateQueries({ queryKey: ["posvenda-reunioes-cliente", carteiraId] });
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium flex items-center gap-1"><Video className="h-4 w-4" />Reuniões gravadas (tl;dv)</div>
      {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : q.error ? (
        <p className="text-sm text-muted-foreground">Reuniões indisponíveis (migração 0127 ainda não aplicada?).</p>
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma reunião gravada com este cliente.</p>
      ) : (
        (q.data ?? []).map((r) => <CartaoReuniao key={r.id} r={r} onMudou={mudou} />)
      )}
    </div>
  );
}

function VincularDialog({ reuniao, clientes, onClose, onFeito }: { reuniao: Reuniao; clientes: ClienteMin[]; onClose: () => void; onFeito: () => void }) {
  const vincular = useServerFn(vincularReuniaoManual);
  const [busca, setBusca] = useState("");
  const [salvando, setSalvando] = useState(false);
  const lista = useMemo(() => {
    const t = busca.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    const dig = busca.replace(/\D/g, "");
    if (!t) return clientes.slice(0, 30);
    return clientes.filter((c) => c.nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().includes(t) || (dig.length >= 4 && c.documento.includes(dig))).slice(0, 30);
  }, [busca, clientes]);
  const escolher = async (c: ClienteMin) => {
    setSalvando(true);
    try {
      await vincular({ data: { reuniaoId: reuniao.id, carteiraId: c.id } });
      toast.success(`Reunião ligada a ${c.nome}.`);
      onFeito(); onClose();
    } catch (e: any) { toast.error(e?.message ?? "Não foi possível vincular."); }
    finally { setSalvando(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Vincular · {reuniao.titulo}</DialogTitle></DialogHeader>
        {reuniao.participantes?.length > 0 && <p className="text-xs text-muted-foreground">Participantes: {reuniao.participantes.join(", ")}</p>}
        <div className="relative"><Search className="h-4 w-4 absolute left-2 top-2.5 text-muted-foreground" />
          <Input className="pl-8" autoFocus placeholder="Buscar cliente por nome ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
        <div className="max-h-72 overflow-y-auto space-y-1">
          {lista.map((c) => (
            <button key={c.id} disabled={salvando} onClick={() => escolher(c)} className="w-full text-left rounded-md border px-2 py-1.5 text-sm hover:bg-accent disabled:opacity-60">
              {c.nome}<span className="text-xs text-muted-foreground"> · {c.documento}</span>
            </button>
          ))}
          {lista.length === 0 && <p className="text-sm text-muted-foreground">Nenhum cliente encontrado.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ConfigReunioes() {
  const qc = useQueryClient();
  const status = useServerFn(statusReunioesTldv);
  const salvarCfg = useServerFn(salvarConfigReunioesTldv);
  const salvarChave = useServerFn(salvarChaveGoogleReunioes);
  const importar = useServerFn(importarReunioesAgora);
  const st = useQuery({ queryKey: ["posvenda-reunioes-status"], queryFn: () => status() });
  const [pasta, setPasta] = useState<string | null>(null);
  const [ativo, setAtivo] = useState<boolean | null>(null);
  const [chaveAberta, setChaveAberta] = useState(false);
  const [chave, setChave] = useState("");
  const [ocupado, setOcupado] = useState<"" | "salvar" | "ler" | "chave">("");
  const s = st.data;
  const pastaVal = pasta ?? (s?.pastaId ? `https://drive.google.com/drive/folders/${s.pastaId}` : "");
  const ativoVal = ativo ?? !!s?.ativo;
  const recarregar = () => {
    qc.invalidateQueries({ queryKey: ["posvenda-reunioes-status"] });
    qc.invalidateQueries({ queryKey: ["posvenda-reunioes"] });
  };

  const doSalvar = async () => {
    setOcupado("salvar");
    try {
      const r = await salvarCfg({ data: { pasta: pastaVal, ativo: ativoVal } });
      toast.success(r.pastaNome ? `Pasta "${r.pastaNome}" salva.` : "Configuração salva.");
      setPasta(null); setAtivo(null); recarregar();
    } catch (e: any) { toast.error(e?.message ?? "Não foi possível salvar."); }
    finally { setOcupado(""); }
  };
  const doLer = async () => {
    setOcupado("ler");
    try {
      const r = await importar();
      if (!r.ok) throw new Error(r.erro || "Falha ao ler a pasta.");
      toast.success(r.novas ? `${r.novas} reunião(ões) nova(s): ${r.vinculadas} ligada(s) ao cliente, ${r.aVincular} a vincular${r.restantes ? ` · faltam ${r.restantes}, clique de novo` : ""}.` : "Nenhuma reunião nova na pasta.");
      recarregar();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao ler a pasta."); }
    finally { setOcupado(""); }
  };
  const doChave = async () => {
    setOcupado("chave");
    try {
      const r = await salvarChave({ data: { json: chave } });
      toast.success(r.email ? `Chave salva. Compartilhe a pasta com ${r.email}.` : "Chave removida.");
      setChave(""); setChaveAberta(false); recarregar();
    } catch (e: any) { toast.error(e?.message ?? "Não foi possível salvar a chave."); }
    finally { setOcupado(""); }
  };

  if (st.isLoading) return <Loader2 className="h-4 w-4 animate-spin" />;
  if (st.error) return <p className="text-sm text-destructive">{(st.error as Error).message}</p>;
  const res: any = s?.ultimoResultado;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">Leitura das reuniões do tl;dv</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          No tl;dv, ligue a integração com o Google Drive para salvar cada reunião numa pasta. O sistema lê essa pasta uma vez por dia, às 7h10 da manhã (ou na hora, pelo botão),
          liga a reunião ao cliente pelo e-mail dos participantes (ou pelo nome do cliente no título) e a IA anota o resumo e as pendências.
        </p>
        <div className="rounded-md border p-2 space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" />
            {s?.driveModo === "conta_servico" ? (
              <span>Drive lido pela conta de serviço <b className="break-all">{s.contaServicoEmail}</b>. Compartilhe a pasta com esse e-mail (leitor).</span>
            ) : s?.driveModo === "lovable" ? (
              <span>Drive lido pelo conector do Lovable.</span>
            ) : (
              <span className="text-amber-600">Google Drive ainda não configurado: falta a chave da conta de serviço Google.</span>
            )}
          </div>
          {s?.ehAdmin && (
            chaveAberta ? (
              <div className="space-y-2">
                <Textarea rows={4} placeholder='Cole aqui o conteúdo do arquivo JSON da chave ({"type":"service_account", ...})' value={chave} onChange={(e) => setChave(e.target.value)} />
                <div className="flex gap-2">
                  <Button size="sm" onClick={doChave} disabled={ocupado !== ""}>{ocupado === "chave" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar chave</Button>
                  <Button size="sm" variant="ghost" onClick={() => setChaveAberta(false)}>Cancelar</Button>
                </div>
              </div>
            ) : <Button size="sm" variant="outline" onClick={() => setChaveAberta(true)}>{s?.driveModo === "conta_servico" ? "Trocar chave do Google" : "Cadastrar chave do Google"}</Button>
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] items-end">
          <div><Label>Link da pasta do Google Drive</Label>
            <Input value={pastaVal} disabled={!s?.podeConfigurar} placeholder="https://drive.google.com/drive/folders/..." onChange={(e) => setPasta(e.target.value)} /></div>
          <label className="flex items-center gap-2 h-10"><Switch checked={ativoVal} disabled={!s?.podeConfigurar} onCheckedChange={setAtivo} />Ler automaticamente</label>
        </div>
        <div className="flex flex-wrap gap-2">
          {s?.podeConfigurar && <Button size="sm" onClick={doSalvar} disabled={ocupado !== ""}>{ocupado === "salvar" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>}
          <Button size="sm" variant="outline" onClick={doLer} disabled={ocupado !== "" || !s?.pastaId}>
            {ocupado === "ler" ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}Ler a pasta agora
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Última leitura: {dataHora(s?.ultimaLeitura ?? null)}
          {res?.ok ? ` · ${res.novas} nova(s), ${res.vinculadas} ligada(s), ${res.aVincular} a vincular` : ""}
          {s?.ultimoErro ? <span className="text-destructive"> · {s.ultimoErro}</span> : null}
        </p>
      </CardContent>
    </Card>
  );
}

/** Aba "Reuniões" do pós-venda: configuração, reuniões a vincular e as últimas reuniões. */
export function ReunioesPosVendaAba({ clientes, onAbrirCliente }: { clientes: ClienteMin[]; onAbrirCliente: (id: string) => void }) {
  const qc = useQueryClient();
  const [vincular, setVincular] = useState<Reuniao | null>(null);
  const q = useQuery({
    queryKey: ["posvenda-reunioes"],
    queryFn: async () => {
      const { data, error } = await db.from("crm_posvenda_reunioes").select(CAMPOS).neq("status", "ignorada").order("realizada_em", { ascending: false }).limit(300);
      if (error) throw error;
      return (data ?? []) as Reuniao[];
    },
  });
  const nomes = useMemo(() => new Map(clientes.map((c) => [c.id, c.nome])), [clientes]);
  const mudou = () => qc.invalidateQueries({ queryKey: ["posvenda-reunioes"] });
  const aVincular = (q.data ?? []).filter((r) => r.status === "a_vincular");
  const vinculadas = (q.data ?? []).filter((r) => r.status === "vinculada");
  const ignorar = async (r: Reuniao) => {
    if (!confirm("Ignorar esta reunião? Ela sai da lista (não é de cliente).")) return;
    const { error } = await db.from("crm_posvenda_reunioes").update({ status: "ignorada" }).eq("id", r.id);
    if (error) return toast.error(error.message);
    mudou();
  };

  return (
    <div className="space-y-4">
      <ConfigReunioes />
      {q.error ? (
        <p className="text-sm text-destructive">Não foi possível carregar as reuniões: {(q.error as Error).message}</p>
      ) : q.isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : (
        <>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Reuniões a vincular ({aVincular.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {aVincular.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma reunião esperando cliente.</p> : aVincular.map((r) => (
                <CartaoReuniao key={r.id} r={r} onMudou={mudou} acoes={<>
                  <Button size="sm" onClick={() => setVincular(r)}><Link2 className="h-4 w-4 mr-1" />Vincular</Button>
                  <Button size="sm" variant="ghost" title="Não é de cliente" onClick={() => ignorar(r)}><EyeOff className="h-4 w-4" /></Button>
                </>} />
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Últimas reuniões com clientes</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {vinculadas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma reunião ligada a cliente ainda.</p> : vinculadas.slice(0, 50).map((r) => (
                <CartaoReuniao key={r.id} r={r} nomeCliente={r.carteira_id ? nomes.get(r.carteira_id) ?? null : null} onMudou={mudou}
                  acoes={r.carteira_id ? <Button size="sm" variant="outline" onClick={() => onAbrirCliente(r.carteira_id!)}>Abrir cliente</Button> : null} />
              ))}
            </CardContent>
          </Card>
        </>
      )}
      {vincular && <VincularDialog reuniao={vincular} clientes={clientes} onClose={() => setVincular(null)} onFeito={() => { mudou(); qc.invalidateQueries({ queryKey: ["posvenda-contatos"] }); qc.invalidateQueries({ queryKey: ["posvenda-carteira"] }); }} />}
    </div>
  );
}
