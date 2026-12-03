import { useState } from "react";
import { useLocation } from "@tanstack/react-router";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import { Check, Download, FileText, Loader2, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MD_CLASS } from "@/components/gamificacao/gamif-data";
import { linkAnexo, useAcoesLeitura, useComunicadosPendentes } from "./dados";

/**
 * Comunicado marcado "Exigir ciência ao entrar": abre por cima do sistema para quem ainda não confirmou
 * e só fecha com "Li e estou ciente". Na própria tela de Comunicados não aparece.
 */
export function ComunicadoObrigatorio() {
  const { pathname } = useLocation();
  const pendentes = useComunicadosPendentes();
  const { ciente } = useAcoesLeitura();
  const [salvando, setSalvando] = useState(false);
  const c = pendentes.find((x) => x.exige_ao_entrar);
  if (!c || pathname.startsWith("/comunicados") || pathname.startsWith("/painel-tv")) return null;

  return (
    <Dialog open>
      <DialogContent
        className="max-h-[90vh] max-w-xl overflow-y-auto [&>button]:hidden"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Megaphone className="h-5 w-5" /> {c.titulo}
          </DialogTitle>
          <DialogDescription>Comunicado interno obrigatório. Leia e confirme para continuar.</DialogDescription>
        </DialogHeader>
        <div className={MD_CLASS}>
          <ReactMarkdown>{c.corpo || ""}</ReactMarkdown>
        </div>
        {c.anexos?.length > 0 && (
          <div className="space-y-1.5">
            {c.anexos.map((a) => (
              <button
                key={a.path}
                type="button"
                onClick={async () => {
                  const url = await linkAnexo(a.path);
                  if (url) window.open(url, "_blank", "noopener");
                }}
                className="flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm hover:bg-muted/50"
              >
                <FileText className="h-4 w-4" />
                <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                <Download className="h-4 w-4 text-muted-foreground" />
              </button>
            ))}
          </div>
        )}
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
      </DialogContent>
    </Dialog>
  );
}
