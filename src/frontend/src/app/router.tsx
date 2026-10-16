import { lazy, type ComponentType } from "react";
import { createBrowserRouter, Navigate, type RouteObject } from "react-router-dom";
import { ClientLayout } from "./layouts/ClientLayout";
import { RequireAdmin } from "./guards/RequireAdmin";
import { RequireCliente } from "./guards/RequireCliente";
import { RequireTelefone } from "./guards/RequireTelefone";
import { RequirePlatformAdmin } from "./guards/RequirePlatformAdmin";
import { LandingPage } from "@/features/landing/LandingPage";
import { isApexDomain, isPlatformDomain } from "@/lib/domain";
import { SitePage } from "@/features/booking/SitePage";
import { PlanosPage } from "@/features/booking/PlanosPage";
import { ServicosClientePage } from "@/features/booking/ServicosClientePage";
import { RequireDono } from "./guards/RequireDono";
import { ExigeSiteNoAr, GuardaBarbearia } from "./GuardaBarbearia";

/**
 * Telas carregadas sob demanda: quem abre o site da barbearia ou a landing não
 * baixa o painel, a plataforma nem os relatórios. A primeira tela pública
 * (landing, vitrine, serviços e planos) continua no bundle principal.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- só a restrição; cada tela mantém as próprias props em M[K]
type Tela = ComponentType<any>;

function lazyPage<M extends Record<K, Tela>, K extends keyof M>(carregar: () => Promise<M>, nome: K) {
  return lazy(() => carregar().then((m) => ({ default: m[nome] })));
}

const AdminLayout = lazyPage(() => import("./layouts/AdminLayout"), "AdminLayout");
const PlatformLayout = lazyPage(() => import("./layouts/PlatformLayout"), "PlatformLayout");
const PlatformLoginPage = lazyPage(() => import("@/features/platform/PlatformLoginPage"), "PlatformLoginPage");
const PlatformDashboardPage = lazyPage(() => import("@/features/platform/DashboardPage"), "PlatformDashboardPage");
const TenantsPage = lazyPage(() => import("@/features/platform/TenantsPage"), "TenantsPage");
const TenantDetailPage = lazyPage(() => import("@/features/platform/TenantDetailPage"), "TenantDetailPage");
const PlansPage = lazyPage(() => import("@/features/platform/PlansPage"), "PlansPage");
const SubscriptionsPage = lazyPage(() => import("@/features/platform/SubscriptionsPage"), "SubscriptionsPage");
const InvoicesPage = lazyPage(() => import("@/features/platform/InvoicesPage"), "InvoicesPage");
const PaymentsPage = lazyPage(() => import("@/features/platform/PaymentsPage"), "PaymentsPage");
const WhatsAppPage = lazyPage(() => import("@/features/platform/WhatsAppPage"), "WhatsAppPage");
const AdminsPage = lazyPage(() => import("@/features/platform/AdminsPage"), "AdminsPage");
const AuditPage = lazyPage(() => import("@/features/platform/AuditPage"), "AuditPage");
const OrganizationsPage = lazyPage(() => import("@/features/platform/OrganizationsPage"), "OrganizationsPage");
const OrganizationDetailPage = lazyPage(() => import("@/features/platform/OrganizationsPage"), "OrganizationDetailPage");
const AdminLoginPage = lazyPage(() => import("@/features/auth/AdminLoginPage"), "AdminLoginPage");
const OnboardingPage = lazyPage(() => import("@/features/onboarding/OnboardingPage"), "OnboardingPage");
const ProvisioningPage = lazyPage(() => import("@/features/onboarding/ProvisioningPage"), "ProvisioningPage");
const PrimeirosPassosPage = lazyPage(() => import("@/features/onboarding/PrimeirosPassosPage"), "PrimeirosPassosPage");
const EntrarBarbeariaPage = lazyPage(() => import("@/features/onboarding/EntrarBarbeariaPage"), "EntrarBarbeariaPage");
const ClienteLoginPage = lazyPage(() => import("@/features/auth/ClienteLoginPage"), "ClienteLoginPage");
const ClienteRegisterPage = lazyPage(() => import("@/features/auth/ClienteRegisterPage"), "ClienteRegisterPage");
const GoogleCallbackPage = lazyPage(() => import("@/features/auth/GoogleCallbackPage"), "GoogleCallbackPage");
const AdminGoogleCallbackPage = lazyPage(() => import("@/features/auth/AdminGoogleCallbackPage"), "AdminGoogleCallbackPage");
const ForgotPasswordPage = lazyPage(() => import("@/features/auth/ForgotPasswordPage"), "ForgotPasswordPage");
const ResetPasswordPage = lazyPage(() => import("@/features/auth/ResetPasswordPage"), "ResetPasswordPage");
const DashboardPage = lazyPage(() => import("@/features/dashboard/DashboardPage"), "DashboardPage");
const AgendaPage = lazyPage(() => import("@/features/agenda/AgendaPage"), "AgendaPage");
const BookingWizardPage = lazyPage(() => import("@/features/booking/BookingWizardPage"), "BookingWizardPage");
const PixPage = lazyPage(() => import("@/features/booking/PixPage"), "PixPage");
const CartaoPage = lazyPage(() => import("@/features/booking/CartaoPage"), "CartaoPage");
const BookingSuccessPage = lazyPage(() => import("@/features/booking/BookingSuccessPage"), "BookingSuccessPage");
const CheckoutPage = lazyPage(() => import("@/features/booking/CheckoutPage"), "CheckoutPage");
const CheckoutSuccessPage = lazyPage(() => import("@/features/booking/CheckoutSuccessPage"), "CheckoutSuccessPage");
const ContaPage = lazyPage(() => import("@/features/booking/ContaPage"), "ContaPage");
const SubscriptionManagementPage = lazyPage(() => import("@/features/booking/SubscriptionManagementPage"), "SubscriptionManagementPage");
const AgendamentosPage = lazyPage(() => import("@/features/booking/AgendamentosPage"), "AgendamentosPage");
const ExtratoPage = lazyPage(() => import("@/features/extrato/ExtratoPage"), "ExtratoPage");
const ClientesListPage = lazyPage(() => import("@/features/clientes/ClientesListPage"), "ClientesListPage");
const ClientePerfilPage = lazyPage(() => import("@/features/clientes/ClientePerfilPage"), "ClientePerfilPage");
const AssinaturasPage = lazyPage(() => import("@/features/assinaturas/AssinaturasPage"), "AssinaturasPage");
const ServicosPage = lazyPage(() => import("@/features/servicos/ServicosPage"), "ServicosPage");
const EquipePage = lazyPage(() => import("@/features/equipe/EquipePage"), "EquipePage");
const CaixaPage = lazyPage(() => import("@/features/caixa/CaixaPage"), "CaixaPage");
const EstoquePage = lazyPage(() => import("@/features/estoque/EstoquePage"), "EstoquePage");
const RelatoriosPage = lazyPage(() => import("@/features/relatorios/RelatoriosPage"), "RelatoriosPage");
const ConsolidadoPage = lazyPage(() => import("@/features/rede/ConsolidadoPage"), "ConsolidadoPage");
const DespesasPage = lazyPage(() => import("@/features/despesas/DespesasPage"), "DespesasPage");
const ConfiguracoesPage = lazyPage(() => import("@/features/configuracoes/ConfiguracoesPage"), "ConfiguracoesPage");
const FaturasPage = lazyPage(() => import("@/features/faturas/FaturasPage"), "FaturasPage");
const DataDeletionPage = lazyPage(() => import("@/features/legal/LegalPages"), "DataDeletionPage");
const PrivacyPolicyPage = lazyPage(() => import("@/features/legal/LegalPages"), "PrivacyPolicyPage");
const TermsOfUsePage = lazyPage(() => import("@/features/legal/LegalPages"), "TermsOfUsePage");

/**
 * Raiz "/": o domínio-base mostra a AW Code; app.<domínio> abre o painel da
 * plataforma; os demais subdomínios mostram o site da respectiva barbearia.
 */
function RootRoute() {
  if (isApexDomain()) return <LandingPage />;
  if (isPlatformDomain()) return <Navigate to="/platform" replace />;
  return (
    <GuardaBarbearia>
      <ClientLayout />
    </GuardaBarbearia>
  );
}

/**
 * Rotas dos endereços da AW Code, da plataforma e das barbearias. O endereço de
 * uma rede usa outro router (features/site-da-rede), por isso este só é criado
 * em criarRouterDoApp — nunca ao importar o módulo.
 */
export const rotasDoApp: RouteObject[] = [
  // Telas de login (rotas distintas: cliente x painel).
  { path: "/login", element: <ExigeSiteNoAr><ClienteLoginPage /></ExigeSiteNoAr> },
  { path: "/login/google", element: <GoogleCallbackPage /> },
  { path: "/cadastrar", element: <ExigeSiteNoAr><ClienteRegisterPage /></ExigeSiteNoAr> },
  // "Esqueci a senha": pedido (cliente/painel) e a tela de nova senha (link do e-mail).
  { path: "/recuperar-senha", element: <ExigeSiteNoAr><ForgotPasswordPage tipo="cliente" /></ExigeSiteNoAr> },
  { path: "/admin/recuperar-senha", element: <ForgotPasswordPage tipo="admin" /> },
  { path: "/redefinir-senha", element: <ResetPasswordPage /> },
  { path: "/admin/login", element: <AdminLoginPage /> },
  { path: "/admin/login/google", element: <AdminGoogleCallbackPage /> },
  // Onboarding público de novas barbearias (fora do contexto de tenant).
  { path: "/cadastrar-barbearia", element: <OnboardingPage /> },
  // Dono entrando pelo site da AW Code: leva ao painel no endereço da barbearia.
  { path: "/entrar", element: <EntrarBarbeariaPage /> },
  { path: "/cadastro/processando", element: <ProvisioningPage /> },
  { path: "/politica-de-privacidade", element: <PrivacyPolicyPage /> },
  { path: "/termos-de-uso", element: <TermsOfUsePage /> },
  { path: "/exclusao-de-dados", element: <DataDeletionPage /> },
  // Painel da PLATAFORMA (app.dominio) — sessão de platform admin, separada.
  { path: "/platform/login", element: <PlatformLoginPage /> },
  {
    path: "/platform",
    element: <RequirePlatformAdmin />,
    children: [
      {
        element: <PlatformLayout />,
        children: [
          { index: true, element: <PlatformDashboardPage /> },
          { path: "tenants", element: <TenantsPage /> },
          { path: "tenants/:id", element: <TenantDetailPage /> },
          { path: "redes", element: <OrganizationsPage /> },
          { path: "redes/:id", element: <OrganizationDetailPage /> },
          { path: "planos", element: <PlansPage /> },
          { path: "assinaturas", element: <SubscriptionsPage /> },
          { path: "faturas", element: <InvoicesPage /> },
          { path: "pagamentos", element: <PaymentsPage /> },
          { path: "whatsapp", element: <WhatsAppPage /> },
          { path: "admins", element: <AdminsPage /> },
          { path: "auditoria", element: <AuditPage /> },
        ],
      },
    ],
  },
  {
    path: "/admin",
    // Painel inteiro exige sessão de admin.
    element: <RequireAdmin />,
    children: [
      {
        element: <AdminLayout />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: "primeiros-passos", element: <PrimeirosPassosPage /> },
          { path: "agenda", element: <AgendaPage /> },
          { path: "clientes", element: <ClientesListPage /> },
          { path: "clientes/:id", element: <ClientePerfilPage /> },
          { path: "assinaturas", element: <AssinaturasPage /> },
          { path: "servicos", element: <ServicosPage /> },
          { path: "equipe", element: <EquipePage /> },
          { path: "caixa", element: <CaixaPage /> },
          { path: "estoque", element: <EstoquePage /> },
          { path: "despesas", element: <DespesasPage /> },
          { path: "relatorios", element: <RelatoriosPage /> },
          // Consolidado da rede: dono da matriz com acesso liberado pela AW Code (o servidor confere a cada consulta).
          {
            path: "rede",
            element: (
              <RequireDono description="Somente o dono da matriz, com acesso liberado pela AW Code, vê o relatório consolidado da rede.">
                <ConsolidadoPage />
              </RequireDono>
            ),
          },
          { path: "configuracoes", element: <ConfiguracoesPage /> },
          // Mensalidade da plataforma: só o dono (também é a área liberada quando o painel está restrito).
          { path: "faturas", element: <RequireDono><FaturasPage /></RequireDono> },
        ],
      },
    ],
  },
  {
    path: "/",
    element: <RootRoute />,
    children: [
      // Vitrine pública do tenant — não exige login. (No apex, RootRoute mostra a
      // landing da plataforma e estas rotas-filhas não são usadas.)
      { index: true, element: <SitePage /> },
      { path: "planos", element: <PlanosPage /> },
      { path: "servicos", element: <ServicosClientePage /> },
      {
        // Conta e agendamento exigem cliente logado.
        element: <RequireCliente />,
        children: [
          { path: "conta", element: <ContaPage /> },
          { path: "conta/assinaturas", element: <SubscriptionManagementPage /> },
          { path: "conta/extrato", element: <ExtratoPage /> },
          { path: "agendamentos", element: <AgendamentosPage /> },
          { path: "assinar/:planoId", element: <CheckoutPage /> },
          { path: "assinar/sucesso", element: <CheckoutSuccessPage /> },
          {
            // Agendar exige, além do login, telefone cadastrado.
            element: <RequireTelefone />,
            children: [
              { path: "agendar", element: <BookingWizardPage /> },
              { path: "agendar/pix", element: <PixPage /> },
              { path: "agendar/cartao", element: <CartaoPage /> },
              { path: "agendar/sucesso", element: <BookingSuccessPage /> },
            ],
          },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
];

export function criarRouterDoApp() {
  return createBrowserRouter(rotasDoApp);
}
