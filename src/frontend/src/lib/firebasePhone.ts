import { getApp, getApps, initializeApp } from 'firebase/app'
import {
  getAuth,
  RecaptchaVerifier,
  signOut,
  signInWithPhoneNumber,
  type Auth,
  type ConfirmationResult,
} from 'firebase/auth'

/**
 * Encapsula o SDK do Firebase Phone Authentication. Fica ISOLADO neste módulo,
 * carregado dinamicamente só quando o provider é 'firebase' (ver
 * ./phoneVerification). Assim o SDK não entra no bundle do fluxo WhatsApp nem
 * nos testes, e a diferença do Firebase não vaza para a tela.
 *
 * A config web do Firebase é pública por natureza (identifica o projeto; não é
 * segredo) e vem de variáveis VITE_ — a segurança real está nas regras do
 * Firebase, no reCAPTCHA e na validação do ID token no backend.
 */
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string,
}

let activeVerifier: RecaptchaVerifier | null = null

function validarFirebaseConfig(): void {
  const ausentes = Object.entries(firebaseConfig)
    .filter(([, value]) => !value?.trim())
    .map(([key]) => key)

  if (ausentes.length > 0) {
    throw new Error(`Configuração do Firebase incompleta: ${ausentes.join(', ')}.`)
  }
}

function limparRecaptcha(): void {
  activeVerifier?.clear()
  activeVerifier = null
}

function firebaseAuth(): Auth {
  validarFirebaseConfig()
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig)
  const auth = getAuth(app)
  auth.languageCode = 'pt-BR'

  return auth
}

/**
 * Dispara o SMS pelo Firebase. Usa reCAPTCHA invisível ancorado no elemento
 * `containerId`. Retorna o `ConfirmationResult` que confirma o código depois.
 */
export async function enviarSmsFirebase(e164: string, containerId: string): Promise<ConfirmationResult> {
  const auth = firebaseAuth()
  // Reenvios precisam destruir o widget anterior antes de criar outro no mesmo
  // container; caso contrário o SDK falha com "reCAPTCHA already rendered".
  limparRecaptcha()
  const verifier = new RecaptchaVerifier(auth, containerId, { size: 'invisible' })
  activeVerifier = verifier

  try {
    return await signInWithPhoneNumber(auth, e164, verifier)
  } catch (erro) {
    // Libera o widget para permitir nova tentativa sem recarregar a página.
    limparRecaptcha()
    throw erro
  }
}

/**
 * Confirma o código digitado e devolve o ID token do Firebase (JWT) — que o
 * backend valida antes de emitir o token de verificação.
 */
export async function confirmarSmsFirebase(confirmation: ConfirmationResult, codigo: string): Promise<string> {
  const credencial = await confirmation.confirm(codigo)
  const idToken = await credencial.user.getIdToken()

  // O Firebase é usado somente para comprovar a posse do número; não deve
  // manter uma sessão paralela no navegador depois que o backend recebeu o JWT.
  await signOut(firebaseAuth()).catch(() => undefined)
  limparRecaptcha()

  return idToken
}
