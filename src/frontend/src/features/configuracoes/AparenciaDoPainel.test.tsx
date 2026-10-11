import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { lembrarAparencia } from '@/lib/aparencia'
import { useAuthStore } from '@/store/auth-store'
import { AparenciaDoPainel } from './AparenciaDoPainel'

const h = vi.hoisted(() => ({ barbearia: undefined as unknown }))
vi.mock('@/features/configuracoes/api', () => ({ useBarbearia: () => ({ data: h.barbearia }) }))

const raiz = () => document.documentElement

describe('AparenciaDoPainel — modo de quem está logado + cor do site', () => {
  beforeEach(() => {
    h.barbearia = { aparencia: { tema: 'escuro', corDestaque: '#2f6fe0' } }
    useAuthStore.setState({ adminToken: 't', admin: { id: 1, nome: 'Ana', email: 'a@x.com', perfil: 'dono', temaPainel: 'claro' } })
  })
  afterEach(() => {
    localStorage.clear()
    useAuthStore.setState({ adminToken: null, admin: null })
  })

  it('usa o modo da pessoa (não o do site) com a cor do site; ao sair, volta ao padrão', () => {
    const { unmount } = render(<AparenciaDoPainel />)

    expect(raiz().dataset.tema).toBe('claro') // o site está no escuro; o painel segue a pessoa
    expect(raiz().style.getPropertyValue('--background')).not.toBe('')
    const azul = raiz().style.getPropertyValue('--gold')
    expect(azul).not.toBe('')

    unmount()
    expect(raiz().dataset.tema).toBeUndefined()
    expect(raiz().style.getPropertyValue('--gold')).toBe('')
  })

  it('sem o recurso no plano o site manda o dourado: o painel fica no padrão escuro', () => {
    h.barbearia = { aparencia: { tema: 'escuro', corDestaque: null } }
    useAuthStore.setState({ admin: { id: 1, nome: 'Ana', email: 'a@x.com', perfil: 'dono', temaPainel: 'escuro' } })
    render(<AparenciaDoPainel />)

    expect(raiz().dataset.tema).toBe('escuro')
    expect(raiz().style.getPropertyValue('--gold')).toBe('')
  })

  it('antes do login (tela de entrar) usa o que este aparelho usou por último', () => {
    useAuthStore.setState({ adminToken: null, admin: null })
    h.barbearia = undefined
    lembrarAparencia({ tema: 'claro', corDestaque: '#9b2c4a' }, 'painel')
    render(<AparenciaDoPainel />)

    expect(raiz().dataset.tema).toBe('claro')
    expect(raiz().style.getPropertyValue('--gold')).not.toBe('')
  })
})
