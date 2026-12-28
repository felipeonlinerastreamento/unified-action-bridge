import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { BookOpen, Lock, MessageSquare } from "lucide-react";
import { AppLayout } from "@/components/app-layout";
import { useAuth } from "@/hooks/use-auth";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CatalogosTab } from "@/components/instalacao/catalogos-tab";
import { AtividadeTecnicosTab, novosDosTecnicos, useAtividadeCatalogo } from "@/components/instalacao/atividade-tecnicos-tab";

// Aplicações › Catálogo (migração 0163): catálogos de instalação (aba Catálogos) e o que os técnicos fazem pelo app (aba Técnicos).
// A aba "Instalações feitas" saiu da tela em 28/12/2026; a tabela instalacao_registros continua (o teste de instalação lê a CAN esperada dela).
// Acesso pelo menu "instalacao" (o banco confere o mesmo com menu_liberado).
export const Route = createFileRoute("/catalogo")({
  head: () => ({ meta: [{ title: "Catálogo | Gestão Online" }] }),
  component: CatalogoPage,
});

function CatalogoPage() {
  const { isAuthenticated, isLoading, hasRole } = useAuth();
  const { canSeeMenu, isLoading: permLoading } = useUserPermissions();
  const gestor = hasRole("admin") || hasRole("gestor");
  const [aba, setAba] = useState("catalogos");
  const [abrirCatalogo, setAbrirCatalogo] = useState<string | null>(null);
  const atividade = useAtividadeCatalogo();
  const novos = novosDosTecnicos(atividade.data);

  if (isLoading || !isAuthenticated) return null;
  const liberado = gestor || canSeeMenu("instalacao");

  return (
    <AppLayout>
      {permLoading && !gestor ? null : !liberado ? (
        <div className="py-16 text-center space-y-2">
          <Lock className="h-8 w-8 mx-auto text-muted-foreground" />
          <p className="text-sm text-muted-foreground">O menu Catálogo não está liberado para o seu setor. Peça a um gestor.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Catálogo</h1>
            <p className="text-sm text-muted-foreground">Como instalar em cada máquina e equipamento: ponto CAN, alimentação, fotos e vídeos.</p>
          </div>
          <Tabs value={aba} onValueChange={setAba}>
            <TabsList>
              <TabsTrigger value="catalogos"><BookOpen className="h-4 w-4 mr-1" /> Catálogos</TabsTrigger>
              <TabsTrigger value="tecnicos" title="Comentários, catálogos e arquivos enviados pelos técnicos no app">
                <MessageSquare className="h-4 w-4 mr-1" /> Técnicos
                {novos > 0 && <span className="ml-1.5 rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground" title="Nos últimos 7 dias">{novos}</span>}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="catalogos" className="mt-4"><CatalogosTab podeExcluirTudo={gestor} abrirId={abrirCatalogo} aoAbrir={() => setAbrirCatalogo(null)} /></TabsContent>
            <TabsContent value="tecnicos" className="mt-4"><AtividadeTecnicosTab aoAbrirCatalogo={(id) => { setAbrirCatalogo(id); setAba("catalogos"); }} /></TabsContent>
          </Tabs>
        </div>
      )}
    </AppLayout>
  );
}
