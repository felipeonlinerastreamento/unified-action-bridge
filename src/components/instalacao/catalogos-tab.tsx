// Aplicações › Instalação › Catálogos: manual de instalação de cada equipamento (rastreador, câmera…).
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ExternalLink, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { sincronizarCatalogosDrive } from "@/lib/instalacao.functions";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import type { TableColumn } from "@/lib/table-columns";
import { buscarComSugestoes, limparTextos, rotuloTipo, TIPOS_CATALOGO, validarCatalogo, type CamposBusca, type CatalogoInstalacao } from "@/lib/instalacao";
import { CampoBusca, SugestoesProximas } from "./busca-instalacao";
import { AnexosInstalacao } from "./anexos-instalacao";

const db = supabase as any;

export type CatalogoLinha = CatalogoInstalacao & { id: string; created_by: string | null; created_at: string; updated_at: string; drive_id?: string | null; drive_caminho?: string | null };

/** Nome curto do catálogo: a máquina, ou o equipamento, mais o título quando diferente. */
export function nomeDoCatalogo(c: CatalogoInstalacao): string {
  const base = maquinaDoCatalogo(c) || (c.modelo ?? "");
  return base && base !== c.titulo ? `${base} — ${c.titulo}` : c.titulo;
}

const diaIso = (v?: string | null) => (v ? new Date(v).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) : null);
const diaBr = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? k.split("-").reverse().join("/") : k);

const maquinaDoCatalogo = (c: CatalogoInstalacao) => [c.maquina_marca, c.maquina_modelo].map((v) => (v ?? "").trim()).filter(Boolean).join(" ");

/** O que a busca olha num catálogo: a máquina (ou o fabricante) e o equipamento, título e tipo. */
export const camposBuscaCatalogo = (c: CatalogoInstalacao): CamposBusca => ({
  marca: c.maquina_marca || c.fabricante,
  modelo: c.maquina_modelo,
  outros: [c.maquina_marca ? c.fabricante : null, c.modelo, c.titulo, rotuloTipo(c.tipo), c.maquina_tipo],
});

const COLUNAS: TableColumn<CatalogoLinha>[] = [
  { id: "tipo", label: "Tipo", value: (c) => rotuloTipo(c.tipo) },
  { id: "fabricante", label: "Fabricante", value: (c) => c.fabricante },
  { id: "maquina_tipo", label: "Tipo de máquina", value: (c) => c.maquina_tipo },
  { id: "maquina", label: "Máquina", value: (c) => maquinaDoCatalogo(c) },
  { id: "modelo", label: "Equipamento", value: (c) => c.modelo },
  { id: "titulo", label: "Título", value: (c) => c.titulo },
  { id: "origem", label: "Origem", value: (c) => (c.drive_id ? "Google Drive" : "Cadastrado aqui") },
  { id: "ativo", label: "Ativo", value: (c) => c.ativo, defaultHidden: true },
  { id: "atualizado", label: "Atualizado em", value: (c) => diaIso(c.updated_at), kind: "date", optionLabel: diaBr },
];

export function useCatalogosInstalacao() {
  return useQuery({
    queryKey: ["instalacao-catalogos"],
    queryFn: async () => {
      const { data, error } = await db.from("instalacao_catalogos").select("*").order("modelo", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CatalogoLinha[];
    },
  });
}

/** Só os campos que a tela edita (sem id, datas e autor). */
function camposCatalogo(c: CatalogoInstalacao): CatalogoInstalacao {
  return {
    tipo: c.tipo, fabricante: c.fabricante ?? "", modelo: c.modelo ?? "", titulo: c.titulo ?? "", descricao: c.descricao ?? "",
    link: c.link ?? "", ativo: c.ativo, maquina_tipo: c.maquina_tipo ?? "", maquina_marca: c.maquina_marca ?? "", maquina_modelo: c.maquina_modelo ?? "",
  };
}

const NOVO: CatalogoInstalacao = { tipo: "rastreador", fabricante: "", modelo: "", titulo: "", descricao: "", link: "", ativo: true, maquina_tipo: "", maquina_marca: "", maquina_modelo: "" };

export function CatalogosTab({ podeExcluirTudo }: { podeExcluirTudo: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const lista = useCatalogosInstalacao();
  const [busca, setBusca] = useState("");
  const resultado = useMemo(() => buscarComSugestoes(lista.data ?? [], busca, camposBuscaCatalogo), [lista.data, busca]);
  const tabela = useTableColumns("instalacao-catalogos", COLUNAS, resultado.exatos);
  const [aberto, setAberto] = useState<{ id: string | null; form: CatalogoInstalacao } | null>(null);

  const salvar = useMutation({
    mutationFn: async () => {
      if (!aberto) return null;
      const erros = validarCatalogo(aberto.form);
      if (erros.length) throw new Error(erros.join(" "));
      const linha = limparTextos({ ...aberto.form });
      if (aberto.id) {
        const { error } = await db.from("instalacao_catalogos").update(linha).eq("id", aberto.id);
        if (error) throw error;
        return aberto.id;
      }
      const { data, error } = await db.from("instalacao_catalogos").insert(linha).select("id").single();
      if (error) throw error;
      return data.id as string;
    },
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: ["instalacao-catalogos"] });
      if (aberto && !aberto.id && id) {
        toast.success("Catálogo criado. Agora você pode anexar o manual e as fotos.");
        setAberto({ ...aberto, id });
      } else {
        toast.success("Catálogo salvo.");
        setAberto(null);
      }
    },
    onError: (e: any) => toast.error(e?.message ?? "Falha ao salvar."),
  });

  const excluir = useMutation({
    mutationFn: async (c: CatalogoLinha) => {
      const { data, error } = await db.from("instalacao_catalogos").delete().eq("id", c.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Só quem criou, ou um gestor, pode excluir este catálogo.");
    },
    onSuccess: () => { toast.success("Catálogo excluído."); qc.invalidateQueries({ queryKey: ["instalacao-catalogos"] }); },
    onError: (e: any) => toast.error(e?.message ?? "Falha ao excluir."),
  });

  const sincronizar = useServerFn(sincronizarCatalogosDrive);
  const drive = useMutation({
    mutationFn: () => sincronizar(),
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.motivo); return; }
      toast.success(r.novos ? `${r.novos} catálogo(s) novo(s) do Drive.` : "Catálogos em dia com o Drive.");
      qc.invalidateQueries({ queryKey: ["instalacao-catalogos"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Falha ao ler o Drive."),
  });

  const set = (k: keyof CatalogoInstalacao, v: any) => setAberto((a) => (a ? { ...a, form: { ...a.form, [k]: v } } : a));
  const fabricantes = useMemo(() => Array.from(new Set((lista.data ?? []).map((c) => c.fabricante).filter(Boolean) as string[])).sort(), [lista.data]);
  const linhas = tabela.filteredRows;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Manuais de instalação por máquina ou equipamento. Os da pasta Catalogo do Google Drive abrem direto na pasta.</p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={drive.isPending} onClick={() => drive.mutate()} title="Traz as pastas novas da pasta Catalogo do Google Drive">
            {drive.isPending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />} Atualizar do Drive
          </Button>
          <Button size="sm" onClick={() => setAberto({ id: null, form: { ...NOVO } })}><Plus className="h-4 w-4 mr-1" /> Novo catálogo</Button>
        </div>
      </div>
      <CampoBusca valor={busca} onChange={setBusca} placeholder="Buscar máquina ou equipamento (ex.: Caterpillar 320, J-R12)" />
      {busca.trim() && resultado.exatos.length === 0 && !lista.isLoading && (
        <SugestoesProximas consulta={busca} sugestoes={resultado.sugestoes} nome="catálogo"
          rotulo={(c) => maquinaDoCatalogo(c) || c.modelo || c.titulo} detalhe={(c) => c.maquina_tipo || c.titulo}
          onAbrir={(c) => setAberto({ id: c.id, form: camposCatalogo(c) })} />
      )}
      <TableToolbar state={tabela} fileName="instalacao-catalogos" count={linhas.length} />
      <div className="rounded-md border max-h-[65vh] overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 bg-background z-10">
            <TableRow>
              {tabela.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
              <TableHead className="w-[110px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lista.isLoading ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1}><Loader2 className="h-4 w-4 animate-spin" /></TableCell></TableRow>
            ) : lista.error ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-destructive text-sm">Não foi possível carregar os catálogos (migração 0163 aplicada?).</TableCell></TableRow>
            ) : linhas.length === 0 ? (
              <TableRow><TableCell colSpan={tabela.visibleColumns.length + 1} className="text-sm text-muted-foreground">Nenhum catálogo ainda. Clique em "Novo catálogo" para cadastrar o primeiro (ex.: J-R12).</TableCell></TableRow>
            ) : linhas.map((c) => (
              <TableRow key={c.id} className="cursor-pointer" onClick={() => setAberto({ id: c.id, form: camposCatalogo(c) })}>
                {tabela.visibleColumns.map((col) => (
                  <TableCell key={col.id}>
                    {col.id === "ativo" ? (c.ativo ? <Badge variant="outline">Ativo</Badge> : <Badge variant="secondary">Inativo</Badge>)
                      : col.id === "atualizado" ? diaBr(diaIso(c.updated_at) ?? "")
                      : col.id === "titulo" ? <span className="font-medium">{c.titulo}</span>
                      : String(col.value(c) ?? "")}
                  </TableCell>
                ))}
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    {c.link && <Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir link" onClick={() => window.open(c.link!, "_blank", "noopener")}><ExternalLink className="h-3.5 w-3.5" /></Button>}
                    <Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir / editar" onClick={() => setAberto({ id: c.id, form: camposCatalogo(c) })}><Pencil className="h-3.5 w-3.5" /></Button>
                    {(podeExcluirTudo || c.created_by === user?.id) && (
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" title="Excluir" disabled={excluir.isPending}
                        onClick={() => { if (confirm(`Excluir o catálogo "${c.titulo}" e os arquivos dele? As instalações ligadas a ele continuam, sem o vínculo.`)) excluir.mutate(c); }}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!aberto} onOpenChange={(o) => { if (!o) setAberto(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5" /> {aberto?.id ? "Catálogo de instalação" : "Novo catálogo de instalação"}</DialogTitle>
            <DialogDescription>Como instalar o equipamento: onde ligar, cores dos fios, cuidados. Anexe o manual em PDF e fotos.</DialogDescription>
          </DialogHeader>
          {aberto && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label>Tipo</Label>
                  <Select value={aberto.form.tipo} onValueChange={(v) => set("tipo", v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{TIPOS_CATALOGO.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Fabricante</Label>
                  <Input list="instalacao-fabricantes" value={aberto.form.fabricante ?? ""} onChange={(e) => set("fabricante", e.target.value)} placeholder="Ex.: Jmak" />
                  <datalist id="instalacao-fabricantes">{fabricantes.map((f) => <option key={f} value={f} />)}</datalist>
                </div>
                <div className="space-y-1">
                  <Label>Equipamento</Label>
                  <Input value={aberto.form.modelo ?? ""} onChange={(e) => set("modelo", e.target.value)} placeholder="Ex.: J-R12" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label>Tipo de máquina</Label>
                  <Input value={aberto.form.maquina_tipo ?? ""} onChange={(e) => set("maquina_tipo", e.target.value)} placeholder="Ex.: Máquina pesada" />
                </div>
                <div className="space-y-1">
                  <Label>Máquina: marca</Label>
                  <Input value={aberto.form.maquina_marca ?? ""} onChange={(e) => set("maquina_marca", e.target.value)} placeholder="Ex.: Caterpillar" />
                </div>
                <div className="space-y-1">
                  <Label>Máquina: modelo</Label>
                  <Input value={aberto.form.maquina_modelo ?? ""} onChange={(e) => set("maquina_modelo", e.target.value)} placeholder="Ex.: 320" />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Título *</Label>
                <Input value={aberto.form.titulo} onChange={(e) => set("titulo", e.target.value)} placeholder="Ex.: Instalação do J-R12 com leitura CAN" />
              </div>
              <div className="space-y-1">
                <Label>Passo a passo</Label>
                <Textarea rows={8} value={aberto.form.descricao ?? ""} onChange={(e) => set("descricao", e.target.value)}
                  placeholder={"1. Alimentação: positivo no pós-chave, negativo no chassi.\n2. CAN: CAN H fio ..., CAN L fio ...\n3. Teste no sistema."} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
                <div className="space-y-1">
                  <Label>Link (vídeo ou manual)</Label>
                  <Input value={aberto.form.link ?? ""} onChange={(e) => set("link", e.target.value)} placeholder="https://..." />
                </div>
                <label className="flex items-center gap-2 text-sm pb-2"><Switch checked={aberto.form.ativo} onCheckedChange={(v) => set("ativo", v)} /> Ativo</label>
              </div>
              {aberto.id ? (
                <div className="border-t pt-3"><AnexosInstalacao dono="catalogos" id={aberto.id} podeExcluirTudo={podeExcluirTudo} /></div>
              ) : (
                <p className="text-xs text-muted-foreground border-t pt-3">Depois de salvar, você anexa o PDF e as fotos aqui mesmo.</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(null)}>Fechar</Button>
            <Button onClick={() => salvar.mutate()} disabled={salvar.isPending}>
              {salvar.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
