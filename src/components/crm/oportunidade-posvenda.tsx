// Oportunidade × Pós-venda (migração 0145): anexos da oportunidade, oportunidades na ficha do cliente
// da carteira e o resumo do pós-venda dentro da oportunidade. Regras puras em src/lib/crm-oportunidade-posvenda.ts.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Download, ExternalLink, Loader2, Paperclip, Plus, Trash2, TrendingUp, Video } from "lucide-react";
import { toast } from "sonner";
import { criarOportunidadePosVenda } from "@/lib/posvenda.functions";
import {
  LIMITE_ANEXO_BYTES,
  caminhoAnexoOportunidade,
  itensOfertaPosVenda,
  lerQuantidadeItens,
  lerValorReais,
  ordenarOportunidadesDoCliente,
  situacaoOportunidade,
} from "@/lib/crm-oportunidade-posvenda";

const db = supabase as any;
const BUCKET = "crm-projetos";

const formatBRL = (v: number | null | undefined) =>
  (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";
const tamanho = (b: number | null) =>
  b == null ? "" : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

// ------------------------------------------------------------------ Anexos da oportunidade
/**
 * Envia arquivos para a pasta da oportunidade (bucket crm-projetos) e registra cada um em crm_opportunity_anexos.
 * Arquivo acima do limite é pulado com aviso; se o registro falhar, o arquivo enviado é apagado.
 */
export async function anexarArquivosOportunidade(opportunityId: string, files: File[] | FileList): Promise<number> {
  let enviados = 0;
  for (const f of Array.from(files)) {
    if (f.size > LIMITE_ANEXO_BYTES) { toast.error(`${f.name}: limite de 25 MB.`); continue; }
    const path = caminhoAnexoOportunidade(opportunityId, f.name);
    const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined });
    if (up.error) throw new Error(up.error.message);
    const { error } = await db.from("crm_opportunity_anexos").insert({
      opportunity_id: opportunityId, nome: f.name, path, tamanho: f.size, tipo: f.type || null,
    });
    if (error) { await supabase.storage.from(BUCKET).remove([path]); throw new Error(error.message); }
    enviados++;
  }
  return enviados;
}

/** Campo de arquivo para escolher a proposta (ou outros anexos) antes de a oportunidade existir. */
export function EscolherAnexos({ arquivos, onChange, rotulo = "Proposta (anexo)" }: { arquivos: File[]; onChange: (f: File[]) => void; rotulo?: string }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{rotulo}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1 rounded-md border px-3 h-8 text-sm cursor-pointer hover:bg-accent">
          <Paperclip className="h-4 w-4" />Escolher arquivo
          <input type="file" multiple className="hidden" onChange={(e) => { onChange([...arquivos, ...Array.from(e.target.files ?? [])]); e.target.value = ""; }} />
        </label>
        {arquivos.map((f, i) => (
          <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs">
            {f.name} · {tamanho(f.size)}
            <button type="button" title="Tirar" className="text-muted-foreground hover:text-foreground" onClick={() => onChange(arquivos.filter((_, j) => j !== i))}>×</button>
          </span>
        ))}
      </div>
    </div>
  );
}

type Anexo = { id: string; nome: string; path: string; tamanho: number | null; created_at: string };

/** Anexos da oportunidade (proposta, reunião gravada, fotos...). Bucket privado crm-projetos, pasta oportunidades/<id>/. */
export function AnexosOportunidade({ opportunityId }: { opportunityId: string }) {
  const qc = useQueryClient();
  const [enviando, setEnviando] = useState(false);
  const chave = ["oportunidade-anexos", opportunityId];
  const anexos = useQuery({
    queryKey: chave,
    queryFn: async () => {
      const { data, error } = await db
        .from("crm_opportunity_anexos")
        .select("id, nome, path, tamanho, created_at")
        .eq("opportunity_id", opportunityId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []) as Anexo[];
    },
  });
  const enviar = async (files: FileList | null) => {
    if (!files?.length) return;
    setEnviando(true);
    try {
      const n = await anexarArquivosOportunidade(opportunityId, files);
      if (n) toast.success("Anexo(s) enviado(s).");
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enviar o anexo.");
    } finally {
      setEnviando(false);
      qc.invalidateQueries({ queryKey: chave });
    }
  };
  const abrir = async (path: string) => {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
    if (error || !data) return toast.error(error?.message ?? "Não foi possível abrir.");
    window.open(data.signedUrl, "_blank", "noopener");
  };
  const baixar = async (a: Anexo) => {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.path, 600, { download: a.nome });
    if (error || !data) return toast.error(error?.message ?? "Não foi possível baixar.");
    const link = document.createElement("a");
    link.href = data.signedUrl;
    link.download = a.nome;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };
  const remover = async (a: Anexo) => {
    if (!confirm("Excluir este anexo?")) return;
    const { error } = await db.from("crm_opportunity_anexos").delete().eq("id", a.id);
    if (error) return toast.error(error.message);
    await supabase.storage.from(BUCKET).remove([a.path]);
    qc.invalidateQueries({ queryKey: chave });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium flex items-center gap-1"><Paperclip className="h-4 w-4" />Anexos da oportunidade</div>
        <label className={`inline-flex items-center gap-1 rounded-md border px-3 h-8 text-sm cursor-pointer hover:bg-accent ${enviando ? "opacity-60 pointer-events-none" : ""}`}>
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Anexar
          <input type="file" multiple className="hidden" onChange={(e) => { void enviar(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
      {anexos.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : anexos.error ? (
        <p className="text-sm text-destructive">Não foi possível carregar os anexos (migração 0145 aplicada?).</p>
      ) : (anexos.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum anexo. Anexe a proposta, a gravação da reunião ou o que mais for desta negociação.</p>
      ) : (
        (anexos.data ?? []).map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-2 text-sm border rounded-md px-2 py-1">
            <button type="button" className="truncate text-left hover:underline" onClick={() => abrir(a.path)}>{a.nome}</button>
            <div className="flex items-center gap-2 shrink-0 text-xs text-muted-foreground">
              {tamanho(a.tamanho)} · {dataBR(a.created_at)}
              <Button size="icon" variant="ghost" className="h-7 w-7" title="Baixar" onClick={() => baixar(a)}><Download className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" title="Excluir" onClick={() => remover(a)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Oportunidades na ficha do cliente (Pós-venda)
type OppCliente = { id: string; title: string; expected_value: number | null; status: string | null; stage_id: string | null; created_at: string };

function useEtapas() {
  return useQuery({
    queryKey: ["crm-pipeline-stages-nomes"],
    queryFn: async () => {
      const { data } = await db.from("crm_pipeline_stages").select("id, name");
      return new Map<string, string>((data || []).map((s: any) => [s.id, s.name]));
    },
    staleTime: 5 * 60_000,
  });
}

/** Oportunidades do funil ligadas a este cliente da carteira, com atalho para abrir no funil e criar uma nova. */
export function OportunidadesDoCliente({ carteiraId }: { carteiraId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const etapas = useEtapas();
  const [nova, setNova] = useState<{ titulo: string; qtd: string; valor: string; ativacao: string; arquivos: File[] } | null>(null);
  const [anexosAbertos, setAnexosAbertos] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const chave = ["posvenda-oportunidades", carteiraId];
  const opps = useQuery({
    queryKey: chave,
    queryFn: async () => {
      const { data, error } = await db
        .from("crm_opportunities")
        .select("id, title, expected_value, status, stage_id, created_at")
        .eq("carteira_id", carteiraId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return ordenarOportunidadesDoCliente((data || []) as OppCliente[]);
    },
  });
  const criar = async () => {
    if (!nova?.titulo.trim()) { toast.error("Escreva o que foi oferecido."); return; }
    setSalvando(true);
    try {
      const r = await criarOportunidadePosVenda({
        data: {
          carteira_id: carteiraId,
          titulo: nova.titulo,
          quantidade: lerQuantidadeItens(nova.qtd),
          valor_mensal: lerValorReais(nova.valor),
          ativacao: lerValorReais(nova.ativacao),
          observacao: "",
        },
      });
      if (nova.arquivos.length) {
        try { await anexarArquivosOportunidade(r.id, nova.arquivos); }
        catch (e: any) { toast.error(`Oportunidade criada, mas o anexo não foi enviado: ${e?.message ?? "erro"}`); }
      }
      toast.success("Oportunidade criada no funil.");
      setNova(null);
      qc.invalidateQueries({ queryKey: chave });
      qc.invalidateQueries({ queryKey: ["crm-opportunities"] });
      qc.invalidateQueries({ queryKey: ["posvenda-oportunidades-semana"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Não foi possível criar a oportunidade.");
    } finally {
      setSalvando(false);
    }
  };
  const abrirNoFunil = (id: string) => navigate({ to: "/crm", search: { tab: "pipeline", opp: id } as any });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium flex items-center gap-1"><TrendingUp className="h-4 w-4" />Oportunidades no funil</div>
        {!nova && <Button size="sm" variant="outline" className="h-8" onClick={() => setNova({ titulo: "", qtd: "1", valor: "", ativacao: "", arquivos: [] })}><Plus className="h-4 w-4 mr-1" />Nova oportunidade</Button>}
      </div>
      {nova && (() => {
        const t = itensOfertaPosVenda({ titulo: nova.titulo, quantidade: lerQuantidadeItens(nova.qtd), valorMensal: lerValorReais(nova.valor), ativacao: lerValorReais(nova.ativacao) });
        return (
          <div className="space-y-2 rounded-md border p-2">
            <div className="grid gap-2 sm:grid-cols-[1fr_6rem_9rem_9rem] items-end">
              <div><Label className="text-xs">O que foi oferecido</Label><Input value={nova.titulo} onChange={(e) => setNova({ ...nova, titulo: e.target.value })} placeholder="Ex.: câmeras veiculares" /></div>
              <div><Label className="text-xs">Quantidade</Label><Input inputMode="numeric" value={nova.qtd} onChange={(e) => setNova({ ...nova, qtd: e.target.value.replace(/\D/g, "") })} placeholder="1" /></div>
              <div><Label className="text-xs">Valor por item (R$/mês)</Label><Input inputMode="decimal" value={nova.valor} onChange={(e) => setNova({ ...nova, valor: e.target.value })} /></div>
              <div><Label className="text-xs">Ativação por item (R$)</Label><Input inputMode="decimal" value={nova.ativacao} onChange={(e) => setNova({ ...nova, ativacao: e.target.value })} placeholder="0,00" /></div>
            </div>
            <EscolherAnexos arquivos={nova.arquivos} onChange={(arquivos) => setNova({ ...nova, arquivos })} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Total: {formatBRL(t.totalMensal)}/mês + {formatBRL(t.totalAtivacao)} de ativação</span>
              <div className="flex gap-1">
                <Button size="sm" onClick={criar} disabled={salvando}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Criar</Button>
                <Button size="sm" variant="ghost" onClick={() => setNova(null)}>Cancelar</Button>
              </div>
            </div>
          </div>
        );
      })()}
      {opps.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : opps.error ? (
        <p className="text-sm text-destructive">Não foi possível carregar as oportunidades (migração 0145 aplicada?).</p>
      ) : (opps.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma oportunidade ligada a este cliente.</p>
      ) : (
        (opps.data ?? []).map((o) => {
          const sit = situacaoOportunidade(o.status);
          return (
            <div key={o.id} className="text-sm border rounded-md px-2 py-1 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate">{o.title}</div>
                <div className="text-xs text-muted-foreground">
                  {(o.stage_id && etapas.data?.get(o.stage_id)) || "—"} · {formatBRL(o.expected_value)} · criada em {dataBR(o.created_at)}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Badge variant={sit === "ganha" ? "default" : sit === "perdida" ? "destructive" : "secondary"}>{sit}</Badge>
                <Button size="icon" variant={anexosAbertos === o.id ? "secondary" : "ghost"} className="h-7 w-7" title="Anexos (proposta)" onClick={() => setAnexosAbertos(anexosAbertos === o.id ? null : o.id)}><Paperclip className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir no funil" onClick={() => abrirNoFunil(o.id)}><ExternalLink className="h-4 w-4" /></Button>
              </div>
            </div>
            {anexosAbertos === o.id && <div className="border-t pt-2"><AnexosOportunidade opportunityId={o.id} /></div>}
            </div>
          );
        })
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Pós-venda dentro da oportunidade
/**
 * Resumo do cliente da carteira dentro da oportunidade: classe, contatos e reuniões do tl;dv.
 * Só aparece para quem tem a aba Pós-venda (a carteira não é visível para os outros).
 */
export function PosVendaDaOportunidade({ opportunityId }: { opportunityId: string }) {
  const q = useQuery({
    queryKey: ["oportunidade-posvenda", opportunityId],
    queryFn: async () => {
      const { data: opp } = await db.from("crm_opportunities").select("carteira_id").eq("id", opportunityId).maybeSingle();
      const carteiraId: string | null = opp?.carteira_id ?? null;
      if (!carteiraId) return null;
      const { data: cli } = await db
        .from("crm_posvenda_carteira")
        .select("id, nome, classe, classe_manual, ultimo_contato_em, proximo_contato_em, ultimo_nps")
        .eq("id", carteiraId)
        .maybeSingle();
      if (!cli) return null;
      const [contatos, reunioes] = await Promise.all([
        db.from("crm_posvenda_contatos").select("id, data, resumo, oportunidade, proximo_passo").eq("carteira_id", carteiraId).order("data", { ascending: false }).limit(3),
        db.from("crm_posvenda_reunioes").select("id, titulo, realizada_em, drive_url").eq("carteira_id", carteiraId).eq("status", "vinculada").order("realizada_em", { ascending: false }).limit(5),
      ]);
      return { cli, contatos: (contatos.data ?? []) as any[], reunioes: (reunioes.error ? [] : reunioes.data ?? []) as any[] };
    },
  });
  if (q.isLoading || !q.data) return null;
  const { cli, contatos, reunioes } = q.data;
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="text-sm font-medium flex items-center gap-2">
        Cliente da carteira do Pós-venda <Badge variant="outline">Classe {cli.classe_manual ?? cli.classe ?? "—"}</Badge>
      </div>
      <div className="grid grid-cols-3 gap-2 text-sm">
        <div><div className="text-xs text-muted-foreground">Último contato</div>{dataBR(cli.ultimo_contato_em)}</div>
        <div><div className="text-xs text-muted-foreground">Próximo contato</div>{dataBR(cli.proximo_contato_em)}</div>
        <div><div className="text-xs text-muted-foreground">Último NPS</div>{cli.ultimo_nps ?? "—"}</div>
      </div>
      {contatos.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">Últimos contatos</div>
          {contatos.map((c) => (
            <div key={c.id} className="text-sm border-l-2 pl-2">
              <span className="text-xs text-muted-foreground">{dataBR(c.data)} · </span>{c.resumo || "—"}
              {c.oportunidade && <div className="text-xs">Oferecido: {c.oportunidade}</div>}
            </div>
          ))}
        </div>
      )}
      {reunioes.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">Reuniões gravadas (tl;dv)</div>
          {reunioes.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate flex items-center gap-1"><Video className="h-3.5 w-3.5 shrink-0" />{r.titulo}</span>
              <span className="flex items-center gap-1 shrink-0 text-xs text-muted-foreground">
                {dataBR(r.realizada_em)}
                {r.drive_url && <a href={r.drive_url} target="_blank" rel="noopener noreferrer" title="Abrir no Drive" className="hover:text-foreground"><ExternalLink className="h-3.5 w-3.5" /></a>}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
