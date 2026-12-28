// Arquivos de um catálogo de instalação ou de uma instalação feita (bucket privado "instalacao", migração 0163).
// No catálogo, também dá para vincular uma foto, vídeo ou PDF do Google Drive, sem cópia (migração 0188).
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, FileText, HardDrive, Image as ImageIcon, Loader2, Paperclip, PlayCircle, Trash2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { linkAnexoDrive, vincularArquivoDriveCatalogo } from "@/lib/instalacao.functions";
import { NavegadorDrive } from "./navegador-drive";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { anexoDoDrive, caminhoAnexo, TAMANHO_MAXIMO_ANEXO, tamanhoTexto } from "@/lib/instalacao";
import { ObservacoesArquivo } from "./observacoes-arquivo";

const db = supabase as any;
const BUCKET = "instalacao";

export type AnexoInstalacao = {
  id: string;
  nome: string;
  path: string;
  tamanho: number | null;
  tipo: string | null;
  created_by: string | null;
  created_at: string;
  drive_file_id?: string | null;
};

type Dono = "catalogos" | "registros";
const coluna = (dono: Dono) => (dono === "catalogos" ? "catalogo_id" : "registro_id");

/** Envia arquivos para a pasta do catálogo/instalação e registra cada um. Devolve quantos foram. */
export async function enviarAnexosInstalacao(dono: Dono, id: string, arquivos: File[]): Promise<number> {
  let enviados = 0;
  for (const f of arquivos) {
    if (f.size > TAMANHO_MAXIMO_ANEXO) throw new Error(`"${f.name}" passa de 25 MB.`);
    const path = caminhoAnexo(dono, id, f.name);
    const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined });
    if (up.error) throw new Error(up.error.message);
    const { error } = await db.from("instalacao_anexos").insert({
      [coluna(dono)]: id, nome: f.name, path, tamanho: f.size, tipo: f.type || null,
    });
    if (error) { await supabase.storage.from(BUCKET).remove([path]); throw new Error(error.message); }
    enviados++;
  }
  return enviados;
}

export function AnexosInstalacao({ dono, id, podeExcluirTudo }: { dono: Dono; id: string; podeExcluirTudo: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [navegando, setNavegando] = useState(false);
  const vincular = useServerFn(vincularArquivoDriveCatalogo);
  const linkDrive = useServerFn(linkAnexoDrive);
  const chave = ["instalacao-anexos", dono, id];

  const anexos = useQuery({
    queryKey: chave,
    queryFn: async () => {
      const { data, error } = await db.from("instalacao_anexos")
        .select("id, nome, path, tamanho, tipo, created_by, created_at, drive_file_id")
        .eq(coluna(dono), id).order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as AnexoInstalacao[];
    },
  });

  const enviar = async (files: FileList | null) => {
    const lista = Array.from(files ?? []);
    if (!lista.length) return;
    setEnviando(true);
    try {
      const n = await enviarAnexosInstalacao(dono, id, lista);
      toast.success(n === 1 ? "Arquivo anexado." : `${n} arquivos anexados.`);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enviar o arquivo.");
    } finally {
      setEnviando(false);
      if (input.current) input.current.value = "";
      qc.invalidateQueries({ queryKey: chave });
      qc.invalidateQueries({ queryKey: ["instalacao-anexos-contagem"] });
    }
  };

  const vincularDoDrive = async (fileId: string) => {
    setNavegando(false);
    setEnviando(true);
    try {
      const r = await vincular({ data: { catalogoId: id, fileId } });
      toast.success(r.jaVinculado ? `"${r.nome}" já estava vinculado.` : `"${r.nome}" vinculado do Drive.`);
    } catch (e: any) {
      toast.error(e?.message ?? "Não foi possível vincular o arquivo.");
    } finally {
      setEnviando(false);
      qc.invalidateQueries({ queryKey: chave });
      qc.invalidateQueries({ queryKey: ["instalacao-anexos-contagem"] });
    }
  };

  const abrir = async (a: AnexoInstalacao, baixar = false) => {
    if (anexoDoDrive(a)) {
      try {
        const { url } = await linkDrive({ data: { anexoId: a.id } });
        window.open(baixar ? `${url}&baixar=1` : url, "_blank", "noopener");
      } catch { toast.error("Não foi possível abrir o arquivo do Drive."); }
      return;
    }
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.path, 600, baixar ? { download: a.nome } : undefined);
    if (error || !data?.signedUrl) { toast.error("Não foi possível abrir o arquivo."); return; }
    window.open(data.signedUrl, "_blank", "noopener");
  };

  const excluir = useMutation({
    mutationFn: async (a: AnexoInstalacao) => {
      const { data, error } = await db.from("instalacao_anexos").delete().eq("id", a.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Só quem anexou, ou um gestor, pode excluir este arquivo.");
      // Vinculado do Drive: só tira o vínculo; o arquivo continua no Drive.
      if (!anexoDoDrive(a)) await supabase.storage.from(BUCKET).remove([a.path]);
    },
    onSuccess: () => {
      toast.success("Arquivo excluído.");
      qc.invalidateQueries({ queryKey: chave });
      qc.invalidateQueries({ queryKey: ["instalacao-anexos-contagem"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Falha ao excluir."),
  });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium flex items-center gap-1"><Paperclip className="h-4 w-4" /> Arquivos e fotos</span>
        <input ref={input} type="file" multiple className="hidden" accept="image/*,application/pdf,video/*,.doc,.docx,.xls,.xlsx"
          onChange={(e) => enviar(e.target.files)} />
        <div className="flex gap-2">
          {dono === "catalogos" && (
            <Button size="sm" variant="outline" disabled={enviando} onClick={() => setNavegando(true)} title="Foto, vídeo ou PDF que já está no Drive, sem cópia">
              <HardDrive className="h-4 w-4 mr-1" /> Vincular do Drive
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={enviando} onClick={() => input.current?.click()}>
            {enviando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Paperclip className="h-4 w-4 mr-1" />} Anexar
          </Button>
        </div>
      </div>
      {dono === "catalogos" && (
        <NavegadorDrive aberto={navegando} catalogoId={id} tipo="midia" onFechar={() => setNavegando(false)} onEscolher={(f) => vincularDoDrive(f.id)} />
      )}
      {anexos.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : anexos.error ? (
        <p className="text-sm text-destructive">Não foi possível carregar os arquivos (migração 0163 aplicada?).</p>
      ) : (anexos.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {dono === "registros" ? "Nenhum arquivo. Anexe fotos do ponto CAN, da ligação e do equipamento instalado." : "Nenhum arquivo. Anexe o manual em PDF, fotos ou o esquema de ligação."}
        </p>
      ) : (
        <ul className="space-y-1">
          {(anexos.data ?? []).map((a) => {
            const imagem = (a.tipo ?? "").startsWith("image/");
            const video = (a.tipo ?? "").startsWith("video/");
            const doDrive = anexoDoDrive(a);
            const pode = podeExcluirTudo || a.created_by === user?.id;
            return (
              <li key={a.id} className="rounded border px-2 py-1 text-sm">
                <div className="flex items-center gap-2">
                {imagem ? <ImageIcon className="h-4 w-4 text-muted-foreground" /> : video ? <PlayCircle className="h-4 w-4 text-muted-foreground" /> : <FileText className="h-4 w-4 text-muted-foreground" />}
                <button type="button" className="truncate text-left hover:underline flex-1" onClick={() => abrir(a)} title="Abrir">{a.nome}</button>
                <span className="text-xs text-muted-foreground">{doDrive ? "Do Drive" : tamanhoTexto(a.tamanho)}</span>
                <Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir" onClick={() => abrir(a)}><ExternalLink className="h-3.5 w-3.5" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" title="Baixar" onClick={() => abrir(a, true)}><Download className="h-3.5 w-3.5" /></Button>
                {pode && (
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" title="Excluir" disabled={excluir.isPending}
                    onClick={() => { if (confirm(doDrive ? `Tirar "${a.nome}" do catálogo? O arquivo continua no Drive.` : `Excluir "${a.nome}"?`)) excluir.mutate(a); }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
                </div>
                {dono === "catalogos" && <ObservacoesArquivo catalogoId={id} arquivoId={a.id} arquivoNome={a.nome} podeExcluirTudo={podeExcluirTudo} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
