import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Ícone "i" com a legenda de um indicador. Abre ao passar o mouse ou ao tocar/clicar
 * (funciona no celular e na TV). Em tela cheia, a legenda abre dentro do elemento em tela cheia.
 */
export function InfoTip({
  children,
  titulo,
  className,
  conteudoClassName,
  tamanho = "h-3.5 w-3.5",
}: {
  children: React.ReactNode;
  titulo?: string;
  className?: string;
  conteudoClassName?: string;
  tamanho?: string;
}) {
  const [aberto, setAberto] = React.useState(false);
  const fechar = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const abrirHover = () => { if (fechar.current) clearTimeout(fechar.current); setAberto(true); };
  const fecharHover = () => { fechar.current = setTimeout(() => setAberto(false), 120); };
  const container = typeof document !== "undefined" ? (document.fullscreenElement as HTMLElement | null) ?? undefined : undefined;

  return (
    <PopoverPrimitive.Root open={aberto} onOpenChange={setAberto}>
      <PopoverPrimitive.Trigger
        type="button"
        aria-label={titulo ? `O que é: ${titulo}` : "Legenda"}
        onMouseEnter={abrirHover}
        onMouseLeave={fecharHover}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground/70 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
      >
        <Info className={tamanho} />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal container={container}>
        <PopoverPrimitive.Content
          side="top"
          align="center"
          sideOffset={6}
          collisionPadding={8}
          onMouseEnter={abrirHover}
          onMouseLeave={fecharHover}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className={cn(
            "z-[100] max-w-xs rounded-md border bg-popover p-3 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-popover-foreground shadow-md outline-none",
            conteudoClassName,
          )}
        >
          {titulo && <div className="mb-1 font-semibold">{titulo}</div>}
          <div className="whitespace-pre-line">{children}</div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
