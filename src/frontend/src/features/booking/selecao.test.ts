import { beforeEach, describe, expect, it } from 'vitest'
import type { Servico } from '@/types/domain'
import { montarSelecao } from './selecao'
import { useBookingStore } from './store'

function servico(id: string, nome: string, duracaoMin: number, preco: number): Servico {
  return { id, nome, duracaoMin, preco, comissaoPct: 0, tipo: 'servico', ativo: true } as Servico
}

const CATALOGO = [servico('corte', 'Corte', 30, 50), servico('barba', 'Barba', 20, 30), servico('sobr', 'Sobrancelha', 10, 15)]

describe('montarSelecao', () => {
  it('soma nome, duração e valor na ordem escolhida', () => {
    const s = montarSelecao(CATALOGO, 'corte', ['sobr', 'barba'])
    expect(s.nome).toBe('Corte + Sobrancelha + Barba')
    expect(s.duracaoMin).toBe(60)
    expect(s.preco).toBe(95)
    expect(s.adicionaisIds).toEqual(['sobr', 'barba'])
  })

  it('ignora adicional repetido com o principal ou que saiu do catálogo', () => {
    const s = montarSelecao(CATALOGO, 'corte', ['corte', 'removido'])
    expect(s.adicionaisIds).toEqual([])
    expect(s.nome).toBe('Corte')
  })

  it('sem serviço principal não há seleção', () => {
    expect(montarSelecao(CATALOGO, undefined, ['barba'])).toMatchObject({ nome: '', duracaoMin: 0, preco: 0 })
  })
})

describe('store — adicionais', () => {
  beforeEach(() => useBookingStore.getState().reset())

  it('marca/desmarca e recomeça ao trocar o serviço principal', () => {
    const { setServico, toggleAdicional } = useBookingStore.getState()
    setServico('corte')
    toggleAdicional('barba')
    toggleAdicional('sobr')
    toggleAdicional('barba')
    expect(useBookingStore.getState().adicionais).toEqual(['sobr'])

    setServico('corte') // mesmo serviço: mantém
    expect(useBookingStore.getState().adicionais).toEqual(['sobr'])
    setServico('barba')
    expect(useBookingStore.getState().adicionais).toEqual([])
  })
})
