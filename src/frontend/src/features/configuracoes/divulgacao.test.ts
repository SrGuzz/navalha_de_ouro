import { describe, expect, it } from 'vitest'
import { formatNota } from '@/lib/format'
import { mensagemDeDivulgacao } from './divulgacao'

describe('mensagem de divulgação no WhatsApp', () => {
  it('convida para agendar com o nome em negrito e o link', () => {
    const msg = mensagemDeDivulgacao({ nome: 'AW CODE', link: 'https://awcode.albert.dev.br/' })
    expect(msg.startsWith('💈 *AW CODE* agora tem agendamento online!')).toBe(true)
    expect(msg).toContain('📅 *Agende em poucos toques:* https://awcode.albert.dev.br/')
    expect(msg).toContain('sem precisar ligar nem esperar resposta')
    // Não promete o que a barbearia não oferece.
    expect(msg).not.toContain('WhatsApp.')
    expect(msg).not.toContain('planos')
    expect(msg).not.toContain('📍')
  })

  it('cita lembrete, planos e endereço só quando existem', () => {
    const msg = mensagemDeDivulgacao({
      nome: 'Navalha', link: 'https://n/', whatsappAtivo: true, vendePlanos: true, endereco: '  Rua A, 10  ',
    })
    expect(msg).toContain('✅ A confirmação e o lembrete do seu horário chegam aqui pelo WhatsApp.')
    expect(msg).toContain('👑 Conheça nossos planos de assinatura')
    expect(msg).toContain('📍 Rua A, 10')
    expect(msg.endsWith('Te esperamos! ✂️')).toBe(true)
  })
})

describe('formatNota', () => {
  it('uma casa decimal no formato brasileiro', () => {
    expect(formatNota(5)).toBe('5,0')
    expect(formatNota(4.9)).toBe('4,9')
    expect(formatNota(undefined)).toBe('0,0')
  })
})
