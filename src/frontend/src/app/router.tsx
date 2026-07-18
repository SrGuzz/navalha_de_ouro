import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AdminLayout } from './layouts/AdminLayout'
import { ClientLayout } from './layouts/ClientLayout'
import { LoginPage } from '@/features/auth/LoginPage'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { AgendaPage } from '@/features/agenda/AgendaPage'
import { SitePage } from '@/features/booking/SitePage'
import { BookingWizardPage } from '@/features/booking/BookingWizardPage'
import { PixPage } from '@/features/booking/PixPage'
import { BookingSuccessPage } from '@/features/booking/BookingSuccessPage'
import { CheckoutPage } from '@/features/booking/CheckoutPage'
import { CheckoutSuccessPage } from '@/features/booking/CheckoutSuccessPage'
import { ContaPage } from '@/features/booking/ContaPage'
import { ClientesListPage } from '@/features/clientes/ClientesListPage'
import { ClientePerfilPage } from '@/features/clientes/ClientePerfilPage'
import { AssinaturasPage } from '@/features/assinaturas/AssinaturasPage'
import { ServicosPage } from '@/features/servicos/ServicosPage'
import { EquipePage } from '@/features/equipe/EquipePage'
import { CaixaPage } from '@/features/caixa/CaixaPage'
import { EstoquePage } from '@/features/estoque/EstoquePage'
import { RelatoriosPage } from '@/features/relatorios/RelatoriosPage'
import { ConfiguracoesPage } from '@/features/configuracoes/ConfiguracoesPage'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/admin',
    element: <AdminLayout />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'agenda', element: <AgendaPage /> },
      { path: 'clientes', element: <ClientesListPage /> },
      { path: 'clientes/:id', element: <ClientePerfilPage /> },
      { path: 'assinaturas', element: <AssinaturasPage /> },
      { path: 'servicos', element: <ServicosPage /> },
      { path: 'equipe', element: <EquipePage /> },
      { path: 'caixa', element: <CaixaPage /> },
      { path: 'estoque', element: <EstoquePage /> },
      { path: 'relatorios', element: <RelatoriosPage /> },
      { path: 'configuracoes', element: <ConfiguracoesPage /> },
    ],
  },
  {
    path: '/',
    element: <ClientLayout />,
    children: [
      { index: true, element: <SitePage /> },
      { path: 'agendar', element: <BookingWizardPage /> },
      { path: 'agendar/pix', element: <PixPage /> },
      { path: 'agendar/sucesso', element: <BookingSuccessPage /> },
      { path: 'assinar/:planoId', element: <CheckoutPage /> },
      { path: 'assinar/sucesso', element: <CheckoutSuccessPage /> },
      { path: 'conta', element: <ContaPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
