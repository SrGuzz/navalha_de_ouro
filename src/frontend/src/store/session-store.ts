import { create } from 'zustand'
import type { Perfil } from '@/types/domain'

export interface NavDef {
  id: string
  label: string
  path: string
}

interface RoleInfo {
  nome: string
  label: string
  desc: string
  navIds: string[]
}

export const ROLE_INFO: Record<Perfil, RoleInfo> = {
  dono: {
    nome: 'Ricardo Amaral',
    label: 'Dono / Admin',
    desc: 'Visão completa',
    navIds: [
      'dashboard',
      'agenda',
      'clientes',
      'assinaturas',
      'servicos',
      'equipe',
      'caixa',
      'estoque',
      'despesas',
      'relatorios',
      'config',
      'faturas',
    ],
  },
  gerente: {
    nome: 'Paula Siqueira',
    label: 'Gerente',
    desc: 'Operação da unidade',
    navIds: ['dashboard', 'agenda', 'clientes', 'servicos', 'equipe', 'caixa', 'estoque'],
  },
  barbeiro: {
    nome: 'Rafael Torres',
    label: 'Barbeiro',
    desc: 'Sua agenda e comissões',
    navIds: ['agenda', 'clientes', 'equipe'],
  },
  recepcao: {
    nome: 'Camila Duarte',
    label: 'Recepcionista',
    desc: 'Agenda geral e caixa',
    navIds: ['agenda', 'clientes', 'caixa'],
  },
  cliente: {
    nome: 'Thiago Prado',
    label: 'Cliente',
    desc: 'Área do cliente',
    navIds: [],
  },
}

const NAV_DEFS: Record<string, { label: string; path: string }> = {
  dashboard: { label: 'Dashboard', path: '/admin' },
  agenda: { label: 'Agenda', path: '/admin/agenda' },
  clientes: { label: 'Clientes', path: '/admin/clientes' },
  assinaturas: { label: 'Assinaturas', path: '/admin/assinaturas' },
  servicos: { label: 'Serviços', path: '/admin/servicos' },
  equipe: { label: 'Equipe', path: '/admin/equipe' },
  caixa: { label: 'Comandas / Caixa', path: '/admin/caixa' },
  estoque: { label: 'Estoque', path: '/admin/estoque' },
  despesas: { label: 'Despesas', path: '/admin/despesas' },
  relatorios: { label: 'Relatórios', path: '/admin/relatorios' },
  config: { label: 'Configurações', path: '/admin/configuracoes' },
  faturas: { label: 'Faturas', path: '/admin/faturas' },
}

const BARBEIRO_NAV_LABELS: Record<string, string> = {
  agenda: 'Minha agenda',
  clientes: 'Meus clientes',
  equipe: 'Minhas comissões',
}

export function getNavItems(perfil: Perfil): NavDef[] {
  const role = ROLE_INFO[perfil]
  return role.navIds.map((id) => ({
    id,
    label: perfil === 'barbeiro' ? (BARBEIRO_NAV_LABELS[id] ?? NAV_DEFS[id].label) : NAV_DEFS[id].label,
    path: NAV_DEFS[id].path,
  }))
}

interface SessionState {
  perfil: Perfil
  setPerfil: (perfil: Perfil) => void
}

export const useSessionStore = create<SessionState>((set) => ({
  perfil: 'dono',
  setPerfil: (perfil) => set({ perfil }),
}))
