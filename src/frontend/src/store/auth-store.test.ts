import { seedAuthState } from '@/test/auth-fixture'
import { beforeEach, describe, expect, it } from 'vitest'
import { getAuthToken, useAuthStore } from './auth-store'
import type { Cliente } from '@/types/domain'

const cliente: Cliente = {
  id: 'c1',
  nome: 'Thiago Prado',
  telefone: '(11) 98712-4432',
  email: 'thiago.prado@gmail.com',
  clienteDesde: '2023-03-12',
  visitas: 38,
  faltas: 0,
  fidelidadeSelos: 7,
  creditos: 55,
}

function reset() {
  seedAuthState({ adminToken: null, admin: null, clienteToken: null, cliente: null })
  window.history.pushState({}, '', '/')
}

describe('auth-store', () => {
  beforeEach(reset)

  it('guarda e limpa a sessão do cliente', async () => {
    await useAuthStore.getState().setCliente('tok-c', cliente)
    expect(useAuthStore.getState().clienteToken).toBe('tok-c')
    expect(useAuthStore.getState().cliente?.id).toBe('c1')

    await useAuthStore.getState().clearCliente()
    expect(useAuthStore.getState().cliente).toBeNull()
    expect(useAuthStore.getState().clienteToken).toBeNull()
  })

  it('guarda e limpa a sessão do admin', async () => {
    await useAuthStore.getState().setAdmin('tok-a', { id: 1, nome: 'Ricardo', email: 'r@x.com', perfil: 'dono' })
    expect(useAuthStore.getState().adminToken).toBe('tok-a')
    expect(useAuthStore.getState().admin?.perfil).toBe('dono')

    await useAuthStore.getState().clearAdmin()
    expect(useAuthStore.getState().admin).toBeNull()
  })

  it('escolhe o token pela rota atual: /admin usa o do admin, o resto usa o do cliente', async () => {
    await useAuthStore.getState().setAdmin('tok-a', { id: 1, nome: 'R', email: 'r@x.com', perfil: 'dono' })
    await useAuthStore.getState().setCliente('tok-c', cliente)

    window.history.pushState({}, '', '/admin/agenda')
    expect(getAuthToken()).toBe('tok-a')

    window.history.pushState({}, '', '/conta')
    expect(getAuthToken()).toBe('tok-c')
  })

  it('sem sessão, não há token para anexar', () => {
    expect(getAuthToken()).toBeNull()
  })
})
