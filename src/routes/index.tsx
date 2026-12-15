import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { AuthForm } from "@/components/auth-form";
import { CHAVE_VOLTAR, destinoSeguro } from "@/lib/rotas-publicas";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "Entrar | Gestão Online" },
    { name: "description", content: "Acesse o Gestão Online para gerenciar atendimentos, conversas e agenda." },
    { property: "og:title", content: "Entrar | Gestão Online" },
    { property: "og:description", content: "Acesse sua central de atendimentos e operações Gestão Online." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: IndexPage,
});

function IndexPage() {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <AuthForm />;
  }

  // Entrada do sistema: Chat
  return <MetaRedirect />;
}

function MetaRedirect() {
  const navigate = Route.useNavigate();
  const { user, roles, rolesLoaded } = useAuth();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Usuário de cliente (sem papel da equipe): só a Gestão de eventos.
      if (user?.id && !rolesLoaded) return; // espera os papéis
      if (user?.id && roles.length === 0) {
        navigate({ to: "/gestao-eventos" });
        return;
      }
      if (user?.id) {
        const { data } = await supabase
          .from("profiles")
          .select("panel_only")
          .eq("user_id", user.id)
          .maybeSingle();
        if (!cancelled && (data as any)?.panel_only === true) {
          navigate({ to: "/painel-tv" });
          return;
        }
      }
      // Voltar para a página que foi aberta antes do login.
      let voltar: string | null = null;
      try { voltar = destinoSeguro(sessionStorage.getItem(CHAVE_VOLTAR)); sessionStorage.removeItem(CHAVE_VOLTAR); } catch { /* sem armazenamento */ }
      if (!cancelled && voltar) { window.location.replace(voltar); return; }
      if (!cancelled) navigate({ to: "/central" });
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, roles.length, rolesLoaded, navigate]);

  return null;
}
