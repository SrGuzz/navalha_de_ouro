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

export type PhoneCarrier = 'vivo' | 'tim' | 'claro' | 'algar' | 'outra' | 'nao_informada'

export const PHONE_CARRIERS: ReadonlyArray<{ value: PhoneCarrier; label: string }> = [
  { value: 'vivo', label: 'Vivo' },
  { value: 'tim', label: 'TIM' },
  { value: 'claro', label: 'Claro' },
  { value: 'algar', label: 'Algar' },
  { value: 'outra', label: 'Outra' },
  { value: 'nao_informada', label: 'Não sei / não informar' },
]

export type PhoneDiagnosticEvent = 'send_accepted' | 'send_failed' | 'verify_succeeded' | 'verify_failed'

export interface PhoneDiagnostic {
  event: PhoneDiagnosticEvent
  errorCode?: string
  ddd: string
  phoneLast4: string
  carrier: PhoneCarrier
  clientOccurredAt: string
}

/** Chamadas ao backend, injetadas pela tela (mantém os endpoints fora daqui). */
export interface PhoneServerApi {
  /** WhatsApp: pede o OTP ao backend. (No Firebase o SMS sai pelo SDK.) */
  send: (telefone: string) => Promise<unknown>
  /** Valida no backend: WhatsApp manda { code }; Firebase manda { idToken }. */
  verify: (telefone: string, credencial: { code?: string; idToken?: string }) => Promise<VerifyResult>
  /** Telemetria sanitizada: nunca recebe o telefone completo. */
  diagnostic?: (diagnostic: PhoneDiagnostic) => Promise<unknown>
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

/** Falha de configuração do envio de SMS: não depende do cliente. */
export const ERRO_CONFIGURACAO_SMS =
  'A confirmação por SMS está indisponível nesta barbearia no momento. Fale com a barbearia para concluir o cadastro.'

const ERROS_DE_CONFIGURACAO = new Set([
  'auth/captcha-check-failed',
  'auth/invalid-app-credential',
  'auth/unauthorized-domain',
  'auth/app-not-authorized',
  'auth/billing-not-enabled',
  'auth/operation-not-allowed',
  'auth/invalid-api-key',
  'auth/configuration-not-found',
])

/** Texto genérico usado quando o erro do Firebase não é um dos casos conhecidos. */
export const ERRO_FIREBASE_GENERICO = 'Não foi possível validar o código. Tente novamente.'

/**
 * Traduz os erros do SDK do Firebase Auth para textos amigáveis. O SDK lança
 * erros com mensagem crua em inglês (ex.: "Firebase: Error
 * (auth/invalid-verification-code).") e um `code` estável — usamos o `code`. Fica
 * aqui (sem depender do SDK) para ser testável e para a tela nunca exibir a
 * mensagem crua. `fallback` ajusta o texto genérico ao contexto (envio × validação).
 */
export function mensagemErroFirebase(erro: unknown, fallback: string = ERRO_FIREBASE_GENERICO): string {
  const code = codigoErroFirebase(erro)

  switch (code) {
    case 'auth/invalid-verification-code':
      return 'Código inválido. Verifique e tente novamente.'
    case 'auth/code-expired':
      return 'O código expirou. Reenvie o código e tente novamente.'
    case 'auth/missing-verification-code':
      return 'Digite o código recebido por SMS.'
    case 'auth/invalid-phone-number':
    case 'auth/missing-phone-number':
      return 'Número de telefone inválido.'
    case 'auth/too-many-requests':
      return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'
    case 'auth/quota-exceeded':
      return 'Limite de envios de SMS atingido. Tente novamente mais tarde.'
    case 'auth/invalid-verification-id':
    case 'auth/missing-verification-id':
    case 'auth/session-expired':
      return 'A confirmação expirou. Envie o código de novo.'
    case 'auth/network-request-failed':
    case 'auth/timeout':
      return 'Falha de conexão. Verifique sua internet e tente novamente.'
    case 'auth/internal-error':
    case 'auth/error-code:-39':
      return 'A operadora não conseguiu entregar o SMS agora. Tente de novo em alguns minutos.'
    default:
      // Configuração da barbearia/plataforma (domínio não autorizado, SMS ou
      // cobrança desligados no Firebase): recarregar não resolve, e o cliente
      // não tem o que fazer além de avisar. A falha fica no diagnóstico.
      return ERROS_DE_CONFIGURACAO.has(code) ? ERRO_CONFIGURACAO_SMS : fallback
  }
}

/** Extrai somente o código estável do SDK; nunca retorna a mensagem crua. */
export function codigoErroFirebase(erro: unknown): string {
  return typeof erro === 'object' && erro !== null && 'code' in erro
    ? String((erro as { code: unknown }).code).slice(0, 100)
    : ''
}

export interface PhoneVerifierOptions {
  /** Id do elemento onde o reCAPTCHA invisível do Firebase é ancorado. */
  recaptchaContainerId?: string
  carrier?: PhoneCarrier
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

    const diagnosticar = (telefone: string, event: PhoneDiagnosticEvent, erro?: unknown) => {
      if (!api.diagnostic) return
      const digitos = telefoneDigitos(telefone)
      const diagnostic: PhoneDiagnostic = {
        event,
        ddd: digitos.slice(0, 2),
        phoneLast4: digitos.slice(-4),
        carrier: options.carrier ?? 'nao_informada',
        clientOccurredAt: new Date().toISOString(),
      }
      const errorCode = codigoErroFirebase(erro)
      if (errorCode) diagnostic.errorCode = errorCode
      void api.diagnostic(diagnostic).catch(() => undefined)
    }

    return {
      channel: config.channel,
      async enviar(telefone) {
        try {
          const { enviarSmsFirebase } = await import('./firebasePhone')
          confirmation = await enviarSmsFirebase(telefoneE164(telefone), containerId)
          diagnosticar(telefone, 'send_accepted')
        } catch (erro) {
          diagnosticar(telefone, 'send_failed', erro)
          throw erro
        }
      },
      async confirmar(telefone, codigo) {
        if (!confirmation) {
          throw new Error('Envie o código antes de confirmar.')
        }
        try {
          const { confirmarSmsFirebase } = await import('./firebasePhone')
          const idToken = await confirmarSmsFirebase(confirmation, codigo)
          const result = await api.verify(telefone, { idToken })
          diagnosticar(telefone, result.verified ? 'verify_succeeded' : 'verify_failed')
          return result
        } catch (erro) {
          diagnosticar(telefone, 'verify_failed', erro)
          throw erro
        }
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
