// Confirmação antes de encaminhar para a Gestão (botão "Gestão" do chat e do chamado).
import { useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Loader2, ShieldAlert } from "lucide-react";

export function ConfirmarEscalarGestao({
  children,
  protocolo,
  contato,
  onConfirmar,
}: {
  /** O botão que abre a confirmação. */
  children: ReactNode;
  protocolo?: string | null;
  contato?: string | null;
  onConfirmar: () => Promise<void>;
}) {
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const confirmar = async () => {
    setEnviando(true);
    try {
      await onConfirmar();
      setAberto(false);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <AlertDialog open={aberto} onOpenChange={(v) => !enviando && setAberto(v)}>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5" /> Encaminhar para a Gestão?
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>Será aberto um chamado no setor Gestão para análise deste atendimento.</p>
              {(protocolo || contato) && (
                <p className="text-foreground">
                  {protocolo ? <>Protocolo de origem: <strong>{protocolo}</strong></> : null}
                  {protocolo && contato ? <br /> : null}
                  {contato ? <>Contato: <strong>{contato}</strong></> : null}
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={enviando}>Cancelar</AlertDialogCancel>
          <Button onClick={confirmar} disabled={enviando}>
            {enviando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}Confirmar encaminhamento
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
