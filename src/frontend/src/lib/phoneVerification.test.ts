import { describe, expect, it } from 'vitest'
import {
  ERRO_CONFIGURACAO_SMS,
  ERRO_FIREBASE_GENERICO,
  codigoErroFirebase,
  mascararTelefone,
  mensagemErroFirebase,
  rotuloCanal,
  telefoneE164,
} from './phoneVerification'

describe('mensagemErroFirebase', () => {
  it('traduz código de verificação inválido (o caso do usuário)', () => {
    // O SDK lança um objeto com `code` estável e message crua em inglês.
    const erro = { code: 'auth/invalid-verification-code', message: 'Firebase: Error (auth/invalid-verification-code).' }
    expect(mensagemErroFirebase(erro)).toBe('Código inválido. Verifique e tente novamente.')
  })

  it('traduz os demais erros conhecidos do Firebase Auth', () => {
    expect(mensagemErroFirebase({ code: 'auth/code-expired' })).toMatch(/expirou/i)
    expect(mensagemErroFirebase({ code: 'auth/too-many-requests' })).toMatch(/muitas tentativas/i)
    expect(mensagemErroFirebase({ code: 'auth/invalid-phone-number' })).toMatch(/telefone inválido/i)
    expect(mensagemErroFirebase({ code: 'auth/network-request-failed' })).toMatch(/conexão/i)
    expect(mensagemErroFirebase({ code: 'auth/internal-error' })).toMatch(/operadora/i)
    expect(mensagemErroFirebase({ code: 'auth/invalid-verification-id' })).toMatch(/envie o código de novo/i)
  })

  it('falha de configuração (domínio, SMS ou cobrança no Firebase) manda falar com a barbearia, não recarregar', () => {
    for (const code of ['auth/captcha-check-failed', 'auth/invalid-app-credential', 'auth/unauthorized-domain', 'auth/billing-not-enabled', 'auth/operation-not-allowed']) {
      expect(mensagemErroFirebase({ code })).toBe(ERRO_CONFIGURACAO_SMS)
    }
    expect(ERRO_CONFIGURACAO_SMS).not.toMatch(/recarregue/i)
  })

  it('nunca vaza a mensagem crua: erro desconhecido/estranho cai no texto genérico', () => {
    expect(mensagemErroFirebase({ code: 'auth/algo-novo' })).toBe(ERRO_FIREBASE_GENERICO)
    expect(mensagemErroFirebase(new Error('Firebase: Error (auth/internal-error).'))).toBe(ERRO_FIREBASE_GENERICO)
    expect(mensagemErroFirebase(null)).toBe(ERRO_FIREBASE_GENERICO)
    expect(mensagemErroFirebase('string solta')).toBe(ERRO_FIREBASE_GENERICO)
  })

  it('usa o fallback de contexto (envio) para erro desconhecido, mas não para códigos conhecidos', () => {
    const fallbackEnvio = 'Não foi possível enviar o código. Tente novamente.'
    // Desconhecido → usa o fallback informado.
    expect(mensagemErroFirebase({ code: 'auth/algo-novo' }, fallbackEnvio)).toBe(fallbackEnvio)
    // Conhecido → mantém a mensagem específica, ignora o fallback.
    expect(mensagemErroFirebase({ code: 'auth/too-many-requests' }, fallbackEnvio)).toMatch(/muitas tentativas/i)
  })
})

describe('codigoErroFirebase', () => {
  it('extrai somente o código estável e não a mensagem crua', () => {
    expect(codigoErroFirebase({ code: 'auth/too-many-requests', message: 'telefone 31998663664' }))
      .toBe('auth/too-many-requests')
    expect(codigoErroFirebase(new Error('telefone 31998663664'))).toBe('')
  })
})

describe('telefoneE164 / mascararTelefone / rotuloCanal', () => {
  it('monta o E.164 brasileiro a partir do telefone digitado', () => {
    expect(telefoneE164('(31) 98539-4468')).toBe('+5531985394468')
    expect(telefoneE164('31985394468')).toBe('+5531985394468')
  })

  it('mascara o número expondo só os 4 últimos dígitos', () => {
    expect(mascararTelefone('(31) 98539-4468')).toBe('+55 •••••••4468')
    expect(mascararTelefone('123')).toBe('') // curto demais para mascarar
  })

  it('rotula o canal de forma legível', () => {
    expect(rotuloCanal('sms')).toBe('SMS')
    expect(rotuloCanal('whatsapp')).toBe('WhatsApp')
  })
})
