import { Outlet, Link, createRootRouteWithContext, HeadContent, Scripts, useLocation } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { useEffect } from "react";
import { CHAVE_VOLTAR, rotaPublica } from "@/lib/rotas-publicas";
import { Toaster } from "@/components/ui/sonner";
import { AiFloatingAssistant } from "@/components/ai-floating-assistant";
import { useDailyReviewReminder } from "@/hooks/use-attendance-events";

import appCss from "../styles.css?url";

interface RouterContext {
  queryClient: QueryClient;
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">A página que você procura não existe.</p>
        <div className="mt-6">
          <Link to="/" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
            Ir para início
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
{ title: "Gestão Online" },
      { name: "description", content: "Sistema unificado de chamados, atendimento, operação e estoque — Gestão Online" },
      { property: "og:title", content: "Gestão Online" },
      { name: "twitter:title", content: "Gestão Online" },
      { property: "og:description", content: "Sistema unificado de chamados, atendimento, operação e estoque — Gestão Online" },
      { name: "twitter:description", content: "Sistema unificado de chamados, atendimento, operação e estoque — Gestão Online" },
      { name: "twitter:card", content: "summary" },
      { property: "og:type", content: "website" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/favicon-online.png?v=3" },
      { rel: "shortcut icon", href: "/favicon.ico?v=3" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=3" },
      { rel: "stylesheet", href: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <head><HeadContent /></head>
      <body>{children}<Scripts /></body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  // Páginas abertas pelo cliente (link da proposta) não mostram ferramentas internas.
  const isPublicPage = useLocation({ select: (l) => l.pathname.startsWith("/proposta/") || l.pathname.startsWith("/termo-servico/") || l.pathname.startsWith("/contrato/") });
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <GuardaLogin />
        {!isPublicPage && <GlobalEventsRunner />}
        <Outlet />
        <Toaster />
        {!isPublicPage && <AiFloatingAssistant />}
      </AuthProvider>
    </QueryClientProvider>
  );
}

/**
 * Sem login (ou com a sessão vencida), uma página interna aberta direto (ex.: /empresas) ficava em branco.
 * Leva para o login e, depois de entrar, volta para a página que foi aberta.
 */
function GuardaLogin() {
  const { isAuthenticated, isLoading } = useAuth();
  const loc = useLocation({ select: (l) => ({ pathname: l.pathname, href: l.href }) });
  useEffect(() => {
    if (isLoading || isAuthenticated || rotaPublica(loc.pathname)) return;
    try { sessionStorage.setItem(CHAVE_VOLTAR, loc.href); } catch { /* sem armazenamento */ }
    window.location.replace("/");
  }, [isLoading, isAuthenticated, loc.pathname, loc.href]);
  return null;
}

function GlobalEventsRunner() {
  useDailyReviewReminder();
  return null;
}
