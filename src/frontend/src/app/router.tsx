import { createBrowserRouter, Navigate } from "react-router-dom";
import { AdminLayout } from "./layouts/AdminLayout";
import { ClientLayout } from "./layouts/ClientLayout";
import { PlatformLayout } from "./layouts/PlatformLayout";
import { RequireAdmin } from "./guards/RequireAdmin";
import { RequireCliente } from "./guards/RequireCliente";
import { RequireTelefone } from "./guards/RequireTelefone";
import { RequirePlatformAdmin } from "./guards/RequirePlatformAdmin";
import { PlatformLoginPage } from "@/features/platform/PlatformLoginPage";
import { PlatformDashboardPage } from "@/features/platform/DashboardPage";
import { TenantsPage } from "@/features/platform/TenantsPage";
import { TenantDetailPage } from "@/features/platform/TenantDetailPage";
import { PlansPage } from "@/features/platform/PlansPage";
import { SubscriptionsPage } from "@/features/platform/SubscriptionsPage";
import { InvoicesPage } from "@/features/platform/InvoicesPage";
import { PaymentsPage } from "@/features/platform/PaymentsPage";
import { WhatsAppPage } from "@/features/platform/WhatsAppPage";
import { AdminsPage } from "@/features/platform/AdminsPage";
import { AuditPage } from "@/features/platform/AuditPage";
import { AdminLoginPage } from "@/features/auth/AdminLoginPage";
import { OnboardingPage } from "@/features/onboarding/OnboardingPage";
import { ProvisioningPage } from "@/features/onboarding/ProvisioningPage";
import { PrimeirosPassosPage } from "@/features/onboarding/PrimeirosPassosPage";
import { EntrarBarbeariaPage } from "@/features/onboarding/EntrarBarbeariaPage";
import { ClienteLoginPage } from "@/features/auth/ClienteLoginPage";
import { ClienteRegisterPage } from "@/features/auth/ClienteRegisterPage";
import { LandingPage } from "@/features/landing/LandingPage";
import { isApexDomain, isPlatformDomain } from "@/lib/domain";
import { GoogleCallbackPage } from "@/features/auth/GoogleCallbackPage";
import { AdminGoogleCallbackPage } from "@/features/auth/AdminGoogleCallbackPage";
import { ForgotPasswordPage } from "@/features/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "@/features/auth/ResetPasswordPage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { AgendaPage } from "@/features/agenda/AgendaPage";
import { SitePage } from "@/features/booking/SitePage";
import { PlanosPage } from "@/features/booking/PlanosPage";
import { ServicosClientePage } from "@/features/booking/ServicosClientePage";
import { BookingWizardPage } from "@/features/booking/BookingWizardPage";
import { PixPage } from "@/features/booking/PixPage";
import { CartaoPage } from "@/features/booking/CartaoPage";
import { BookingSuccessPage } from "@/features/booking/BookingSuccessPage";
import { CheckoutPage } from "@/features/booking/CheckoutPage";
import { CheckoutSuccessPage } from "@/features/booking/CheckoutSuccessPage";
import { ContaPage } from "@/features/booking/ContaPage";
import { SubscriptionManagementPage } from "@/features/booking/SubscriptionManagementPage";
import { AgendamentosPage } from "@/features/booking/AgendamentosPage";
import { ExtratoPage } from "@/features/extrato/ExtratoPage";
import { ClientesListPage } from "@/features/clientes/ClientesListPage";
import { ClientePerfilPage } from "@/features/clientes/ClientePerfilPage";
import { AssinaturasPage } from "@/features/assinaturas/AssinaturasPage";
import { ServicosPage } from "@/features/servicos/ServicosPage";
import { EquipePage } from "@/features/equipe/EquipePage";
import { CaixaPage } from "@/features/caixa/CaixaPage";
import { EstoquePage } from "@/features/estoque/EstoquePage";
import { RelatoriosPage } from "@/features/relatorios/RelatoriosPage";
import { DespesasPage } from "@/features/despesas/DespesasPage";
import { ConfiguracoesPage } from "@/features/configuracoes/ConfiguracoesPage";
import { FaturasPage } from "@/features/faturas/FaturasPage";
import { RequireDono } from "./guards/RequireDono";
import { ExigeSiteNoAr, GuardaBarbearia } from "./GuardaBarbearia";
import {
  DataDeletionPage,
  PrivacyPolicyPage,
  TermsOfUsePage,
} from "@/features/legal/LegalPages";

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

export const router = createBrowserRouter([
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
]);
