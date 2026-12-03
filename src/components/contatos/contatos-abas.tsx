import { Link, useLocation } from "@tanstack/react-router";
import { Building2, Users } from "lucide-react";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { URL_TO_MENU_SLUG } from "@/lib/menu-catalog";
import { cn } from "@/lib/utils";

const ABAS = [
  { url: "/contatos", label: "Contatos", icon: Users },
  { url: "/empresas", label: "Empresas", icon: Building2 },
] as const;

/** Abas do menu Contatos (Contatos | Empresas); cada aba segue a própria permissão. */
export function ContatosAbas() {
  const { pathname } = useLocation();
  const { canSeeMenu } = useUserPermissions();
  const visiveis = ABAS.filter((a) => canSeeMenu(URL_TO_MENU_SLUG[a.url]));
  if (visiveis.length < 2) return null;
  return (
    <div className="inline-flex rounded-lg border bg-muted/40 p-1" role="tablist" aria-label="Contatos">
      {visiveis.map((a) => {
        const ativa = pathname === a.url || pathname.startsWith(`${a.url}/`);
        return (
          <Link
            key={a.url}
            to={a.url}
            role="tab"
            aria-selected={ativa}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              ativa ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <a.icon className="h-4 w-4" /> {a.label}
          </Link>
        );
      })}
    </div>
  );
}
