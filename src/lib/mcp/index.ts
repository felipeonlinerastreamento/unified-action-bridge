import { auth, defineMcp } from "@lovable.dev/mcp-js";
import whoamiTool from "./tools/whoami";
import listTicketsTool from "./tools/list-tickets";
import getTicketTool from "./tools/get-ticket";
import listChatsTool from "./tools/list-chats";
import financeiroCategoriasTool from "./tools/financeiro-categorias";
import financeiroRegistradosTool from "./tools/financeiro-documentos-registrados";
import financeiroRegistrarTool from "./tools/financeiro-registrar-documento";
import financeiroCriarCategoriaTool from "./tools/financeiro-criar-categoria";
import estoqueResumoTool from "./tools/estoque-resumo";
import estoqueBuscarTool from "./tools/estoque-buscar";
import estoqueHistoricoTool from "./tools/estoque-historico";
import estoqueTecnicosTool from "./tools/estoque-tecnicos";
import estoqueMovimentarTool from "./tools/estoque-movimentar";
import estoqueAcessoriosTool from "./tools/estoque-acessorios";
import estoqueEntradaAcessorioTool from "./tools/estoque-entrada-acessorio";
import financeiroDreTool from "./tools/financeiro-dre";
import financeiroTotaisTool from "./tools/financeiro-totais";
import financeiroLancamentosTool from "./tools/financeiro-lancamentos";
import chatInternoConversasTool from "./tools/chat-interno-conversas";
import chatInternoEnviarTool from "./tools/chat-interno-enviar";
import crmLembretesTool from "./tools/crm-lembretes";
import crmLembreteConcluirTool from "./tools/crm-lembrete-concluir";
import financeiroMensalidadesPlacasTool from "./tools/financeiro-mensalidades-placas";
import gsystemConsultarTool from "./tools/gsystem-consultar";
import contratosGsystemTool from "./tools/contratos-gsystem";

const projectRef = import.meta.env['VITE_SUPABASE_PROJECT_ID'] ?? "project-ref-unset";

export default defineMcp({
  name: "gs-hub",
  title: "Gestão Online",
  version: "0.1.0",
  instructions:
    "Ferramentas do Gestão Online. Use `whoami` para identificar o usuário conectado e ver quais módulos ele pode usar; não tente ferramentas de módulos bloqueados. " +
    "Atendimentos (menu Atendimentos): `list_tickets` e `get_ticket`, com a data da última atualização de cada chamado; para chamados parados use `list_tickets` com em_aberto, sem_atualizacao_dias e ordem=mais_parados. Conversas do WhatsApp (menu Central): `list_chats`. " +
    "Chat interno da equipe (menu Comunicação interna › Chat): `chat_interno_conversas` (ler) e `chat_interno_enviar`; antes de enviar, mostre ao usuário o destinatário e o texto exato e só envie depois que ele confirmar. " +
    "Estoque (menu Estoque): `estoque_resumo`, `estoque_buscar`, `estoque_historico`, `estoque_tecnicos`, `estoque_movimentar`, `estoque_acessorios` e `estoque_entrada_acessorio`; o usuário costuma falar por áudio, então confirme série, situação e técnico antes de gravar. " +
    "Financeiro (só quem tem acesso ao Financeiro): `financeiro_categorias`, `financeiro_documentos_registrados`, `financeiro_registrar_documento` e `financeiro_criar_categoria`; para análise (só leitura): `financeiro_dre` (DRE do período, resultado operacional separado de empréstimos/aportes/retiradas, com avisos de qualidade dos dados), `financeiro_totais` (por categoria, fornecedor ou centro de custo) e `financeiro_lancamentos` (lista filtrada). " +
    "Contratos (menu Contratos): `contratos_gsystem` lê os contratos anexados nos clientes do GSystem e diz quem tem contrato assinado, sem assinatura ou nenhum (não cria contratos). " +
    "CRM › Oportunidades: `crm_lembretes` (lembretes marcados nas notas das oportunidades; use periodo=hoje para a agenda do dia e atrasados para o que passou) e `crm_lembrete_concluir` (confirme com o usuário antes). " +
    "Todos os dados respeitam as permissões do usuário conectado, as mesmas da tela.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [whoamiTool, listTicketsTool, getTicketTool, listChatsTool, financeiroCategoriasTool, financeiroRegistradosTool, financeiroRegistrarTool, financeiroCriarCategoriaTool,
    financeiroDreTool, financeiroTotaisTool, financeiroLancamentosTool, financeiroMensalidadesPlacasTool, gsystemConsultarTool,
    estoqueResumoTool, estoqueBuscarTool, estoqueHistoricoTool, estoqueTecnicosTool, estoqueMovimentarTool, estoqueAcessoriosTool, estoqueEntradaAcessorioTool,
    chatInternoConversasTool, chatInternoEnviarTool, crmLembretesTool, crmLembreteConcluirTool, contratosGsystemTool],
});
