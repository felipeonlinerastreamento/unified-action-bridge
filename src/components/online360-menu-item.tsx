import { useState } from "react";
import { Truck } from "lucide-react";
import { toast } from "sonner";
import { SidebarMenuSubButton, SidebarMenuSubItem } from "@/components/ui/sidebar";
import { linkEntradaOnline360 } from "@/lib/online360.functions";

/**
 * Aplicações › Online 360: abre o Online 360 numa nova aba já logado (decisão 0094 do Online 360).
 * A aba é aberta no clique (antes da chamada ao servidor) para o navegador não bloquear como pop-up;
 * depois recebe o link de entrada de uso único.
 */
export function Online360MenuItem() {
  const [abrindo, setAbrindo] = useState(false);

  const abrir = async () => {
    if (abrindo) return;
    const janela = window.open("about:blank", "_blank");
    if (janela) {
      janela.opener = null;
      try {
        janela.document.title = "Abrindo o Online 360…";
        janela.document.body.textContent = "Abrindo o Online 360…";
      } catch {
        // aba em branco sem documento ainda: segue sem o aviso
      }
    }
    setAbrindo(true);
    try {
      const { url, semLoginUnico } = await linkEntradaOnline360();
      if (janela) janela.location.replace(url);
      else window.open(url, "_blank", "noopener,noreferrer");
      if (semLoginUnico) toast.info("Entre com o e-mail e a senha do Online 360 (o login único ainda não foi ligado).");
    } catch (e) {
      janela?.close();
      toast.error(e instanceof Error ? e.message : "Não foi possível abrir o Online 360.");
    } finally {
      setAbrindo(false);
    }
  };

  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton asChild>
        <button type="button" className="w-full" onClick={abrir} disabled={abrindo} title="Abre o Online 360 em uma nova aba, já logado">
          <Truck className="h-3.5 w-3.5" />
          <span>{abrindo ? "Abrindo…" : "Online 360"}</span>
        </button>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  );
}
