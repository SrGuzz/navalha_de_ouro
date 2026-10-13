import { describe, expect, it } from 'vitest'
import { destinoDaNotificacao, lerNotificacao } from './push-sw'

describe('notificações no service worker', () => {
  it('lê o formato do backend e ignora o que não é notificação', () => {
    expect(lerNotificacao('{"title":"Novo horário","body":"Thiago · Corte","url":"/admin/agenda","tag":"ag-1"}')).toEqual({
      title: 'Novo horário',
      body: 'Thiago · Corte',
      url: '/admin/agenda',
      tag: 'ag-1',
    })
    expect(lerNotificacao('{"title":"Só título"}')).toEqual({ title: 'Só título', body: '', url: '/', tag: null })
    expect(lerNotificacao('não é json')).toBeNull()
    expect(lerNotificacao('{"body":"sem título"}')).toBeNull()
    expect(lerNotificacao(undefined)).toBeNull()
  })

  it('só abre caminhos deste app', () => {
    const origem = 'https://navalha.albert.dev.br'
    expect(destinoDaNotificacao('/admin/agenda?data=2026-07-02', origem)).toBe(`${origem}/admin/agenda?data=2026-07-02`)
    expect(destinoDaNotificacao('https://golpe.example/x', origem)).toBe(`${origem}/`)
    expect(destinoDaNotificacao('//golpe.example/x', origem)).toBe(`${origem}/`)
    expect(destinoDaNotificacao(42, origem)).toBe(`${origem}/`)
  })
})
