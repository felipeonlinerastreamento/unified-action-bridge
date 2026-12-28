// Arquivos da pasta do Google Drive de um catálogo, abertos pelo próprio Gestão (link assinado de 6 h),
// para quem não tem acesso à pasta no Drive.
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, ExternalLink, FileText, FolderOpen, Image as ImageIcon, Loader2, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { arquivosCatalogo } from "@/lib/instalacao.functions";
import { tamanhoTexto } from "@/lib/instalacao";
import { ObservacoesArquivo } from "./observacoes-arquivo";

function Icone({ tipo }: { tipo: string | null }) {
  if (tipo?.startsWith("image/")) return <ImageIcon className="h-4 w-4 text-muted-foreground shrink-0" />;
  if (tipo?.startsWith("video/")) return <Video className="h-4 w-4 text-muted-foreground shrink-0" />;
  return <FileText className="h-4 w-4 text-muted-foreground shrink-0" />;
}

export function ArquivosDoDrive({ catalogoId, linkPasta, podeExcluirTudo }: { catalogoId: string; linkPasta?: string | null; podeExcluirTudo: boolean }) {
  const ler = useServerFn(arquivosCatalogo);
  const q = useQuery({ queryKey: ["instalacao-arquivos-drive", catalogoId], queryFn: () => ler({ data: { catalogoId } }), staleTime: 5 * 60_000 });
  const doDrive = (q.data?.arquivos ?? []).filter((a) => a.origem === "drive");
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium flex items-center gap-1.5"><FolderOpen className="h-4 w-4" /> Arquivos do Google Drive</p>
        {linkPasta && <a href={linkPasta} target="_blank" rel="noopener" className="text-xs text-primary hover:underline">Abrir a pasta no Drive</a>}
      </div>
      {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" />
        : q.error ? <p className="text-xs text-destructive">{(q.error as Error).message}</p>
        : q.data?.avisoDrive ? <p className="text-xs text-destructive">Não foi possível ler a pasta: {q.data.avisoDrive}</p>
        : doDrive.length === 0 ? <p className="text-xs text-muted-foreground">A pasta do Drive não tem arquivos.</p>
        : (
          <ul className="divide-y rounded-md border">
            {doDrive.map((a) => (
              <li key={a.id} className="px-2 py-1.5 text-sm">
                <div className="flex items-center gap-2">
                <Icone tipo={a.tipo} />
                <span className="flex-1 min-w-0">
                  <span className="block truncate" title={a.nome}>{a.nome}</span>
                  {(a.pasta || a.tamanho) && <span className="block text-xs text-muted-foreground truncate">{[a.pasta, tamanhoTexto(a.tamanho)].filter(Boolean).join(" · ")}</span>}
                </span>
                <Button size="icon" variant="ghost" className="h-7 w-7" title="Abrir" onClick={() => window.open(a.url, "_blank", "noopener")}><ExternalLink className="h-3.5 w-3.5" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" title="Baixar" onClick={() => window.open(`${a.url}&baixar=1`, "_blank", "noopener")}><Download className="h-3.5 w-3.5" /></Button>
                </div>
                <ObservacoesArquivo catalogoId={catalogoId} arquivoId={a.id} arquivoNome={a.nome} podeExcluirTudo={podeExcluirTudo} />
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
