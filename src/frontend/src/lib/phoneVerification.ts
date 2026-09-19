import { telefoneDigitos } from './phone'

/**
 * Abstração de verificação de telefone no cliente — o espelho da abstração do
 * backend. A tela usa sempre a mesma sequência (informar telefone → enviar →
 * informar código → confirmar), sem saber qual provider está ativo. A diferença
 * (Firebase envia o SMS pelo SDK; WhatsApp pede o código ao backend) fica
 * encapsulada aqui. O provider ativo é decidido pelo backend (fonte única).
 */

export type PhoneProvider = 'firebase' | 'whatsapp'

export interface PhoneVerificationConfig {
  provider: PhoneProvider
  /** Canal exibido ao usuário ('sms' no Firebase, 'whatsapp' no WhatsApp). */
  channel: 'sms' | 'whatsapp'
}

export interface VerifyResult {
  verified: boolean
  verificationToken: string
}

/** Chamadas ao backend, injetadas pela tela (mantém os endpoints fora daqui). */
export interface PhoneServerApi {
  /** WhatsApp: pede o OTP ao backend. (No Firebase o SMS sai pelo SDK.) */
  send: (telefone: string) => Promise<unknown>
  /** Valida no backend: WhatsApp manda { code }; Firebase manda { idToken }. */
  verify: (telefone: string, credencial: { code?: string; idToken?: string }) => Promise<VerifyResult>
}

export interface PhoneVerifier {
  readonly channel: 'sms' | 'whatsapp'
  /** Dispara o envio do código (backend no WhatsApp; SDK no Firebase). */
  enviar: (telefone: string) => Promise<void>
  /** Confirma o código digitado e devolve o token de verificação. */
  confirmar: (telefone: string, codigo: string) => Promise<VerifyResult>
}

/** E.164 brasileiro (+55DDDNÚMERO) a partir de um telefone digitado. */
export function telefoneE164(telefone: string): string {
  return `+55${telefoneDigitos(telefone)}`
}

/** Máscara para exibição — mostra só os 4 últimos dígitos (não expõe o número). */
export function mascararTelefone(telefone: string): string {
  const digitos = telefoneDigitos(telefone)
  if (digitos.length < 4) {
    return ''
  }
  const visiveis = digitos.slice(-4)
  const ocultos = '•'.repeat(digitos.length - 4)

  return `+55 ${ocultos}${visiveis}`
}

/** Rótulo legível do canal. */
export function rotuloCanal(channel: 'sms' | 'whatsapp'): string {
  return channel === 'whatsapp' ? 'WhatsApp' : 'SMS'
}

export interface PhoneVerifierOptions {
  /** Id do elemento onde o reCAPTCHA invisível do Firebase é ancorado. */
  recaptchaContainerId?: string
}

/**
 * Cria o verificador conforme o provider ativo. É o ÚNICO ponto do frontend que
 * ramifica por provider (equivalente ao Manager do backend); o restante da tela
 * só conhece a interface PhoneVerifier.
 */
export function criarPhoneVerifier(
  config: PhoneVerificationConfig,
  api: PhoneServerApi,
  options: PhoneVerifierOptions = {},
): PhoneVerifier {
  if (config.provider === 'firebase') {
    const containerId = options.recaptchaContainerId ?? 'recaptcha-container'
    let confirmation: Awaited<ReturnType<typeof import('./firebasePhone')['enviarSmsFirebase']>> | null = null

    return {
      channel: config.channel,
      async enviar(telefone) {
        const { enviarSmsFirebase } = await import('./firebasePhone')
        confirmation = await enviarSmsFirebase(telefoneE164(telefone), containerId)
      },
      async confirmar(telefone, codigo) {
        if (!confirmation) {
          throw new Error('Envie o código antes de confirmar.')
        }
        const { confirmarSmsFirebase } = await import('./firebasePhone')
        const idToken = await confirmarSmsFirebase(confirmation, codigo)

        return api.verify(telefone, { idToken })
      },
    }
  }

  // WhatsApp (e default): todo o fluxo passa pelo backend.
  return {
    channel: config.channel,
    async enviar(telefone) {
      await api.send(telefone)
    },
    confirmar(telefone, codigo) {
      return api.verify(telefone, { code: codigo })
    },
  }
}
