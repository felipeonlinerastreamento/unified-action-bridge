import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, Cable, Lock } from "lucide-react";
import { AppLayout } from "@/components/app-layout";
import { useAuth } from "@/hooks/use-auth";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RegistrosTab } from "@/components/instalacao/registros-tab";
import { CatalogosTab } from "@/components/instalacao/catalogos-tab";

// Aplicações › Instalação (migração 0163): catálogos de instalação e registro das instalações com o ponto CAN.
// Acesso pelo menu "instalacao" (o banco confere o mesmo com menu_liberado).
export const Route = createFileRoute("/instalacao")({
  head: () => ({ meta: [{ title: "Instalação | Gestão Online" }] }),
  component: InstalacaoPage,
});

function InstalacaoPage() {
  const { isAuthenticated, isLoading, hasRole } = useAuth();
  const { canSeeMenu, isLoading: permLoading } = useUserPermissions();
  const gestor = hasRole("admin") || hasRole("gestor");

  if (isLoading || !isAuthenticated) return null;
  const liberado = gestor || canSeeMenu("instalacao");

  return (
    <AppLayout>
      {permLoading && !gestor ? null : !liberado ? (
        <div className="py-16 text-center space-y-2">
          <Lock className="h-8 w-8 mx-auto text-muted-foreground" />
          <p className="text-sm text-muted-foreground">O menu Instalação não está liberado para o seu setor. Peça a um gestor.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Instalação</h1>
            <p className="text-sm text-muted-foreground">Catálogos de instalação dos equipamentos e o ponto CAN de cada máquina já instalada.</p>
          </div>
          <Tabs defaultValue="instalacoes">
            <TabsList>
              <TabsTrigger value="instalacoes"><Cable className="h-4 w-4 mr-1" /> Instalações feitas</TabsTrigger>
              <TabsTrigger value="catalogos"><BookOpen className="h-4 w-4 mr-1" /> Catálogos</TabsTrigger>
            </TabsList>
            <TabsContent value="instalacoes" className="mt-4"><RegistrosTab podeExcluirTudo={gestor} /></TabsContent>
            <TabsContent value="catalogos" className="mt-4"><CatalogosTab podeExcluirTudo={gestor} /></TabsContent>
          </Tabs>
        </div>
      )}
    </AppLayout>
  );
}
