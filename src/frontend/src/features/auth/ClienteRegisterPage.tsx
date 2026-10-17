import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Loader2, Mail, MailCheck, Phone, Sparkles, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { authSnapshot, useAuthStore } from '@/store/auth-store'
import { ApiError } from '@/lib/http'
import { cpfDigitos, cpfValido, formatarCpf } from '@/lib/cpf'
import { formatarTelefone, PHONE_MAX_LENGTH } from '@/lib/phone'
import { criarPhoneVerifier, rotuloCanal, type PhoneCarrier } from '@/lib/phoneVerification'
import { Campo } from '@/features/onboarding/cadastro/Campo'
import { EtapaTelefone, RECAPTCHA_CONTAINER_ID } from '@/features/onboarding/cadastro/EtapaTelefone'
import { ForcaSenha } from '@/features/onboarding/cadastro/ForcaSenha'
import { Stepper } from '@/features/onboarding/cadastro/Stepper'
import { VerificacaoCodigo } from '@/features/onboarding/cadastro/VerificacaoCodigo'
import {
  mensagemGeral,
  sugestaoEmail,
  validarConfirmacao,
  validarEmail,
  validarNome,
  validarSenha,
  validarTelefone,
} from '@/features/onboarding/cadastro/validacao'
import {
  checkEmailCliente,
  fetchPhoneVerificationConfig,
  registrarCliente,
  reportPhoneVerificationDiagnostic,
  sendEmailCodeCliente,
  sendPhoneVerificationCode,
  verifyEmailCodeCliente,
  verifyPhoneVerificationCode,
} from './api'
import { GoogleButton } from './GoogleButton'
import { AuthLayout } from './AuthLayout'

const PASSOS = [
  { titulo: 'Seus dados', icone: UserRound },
  { titulo: 'E-mail', icone: Mail },
  { titulo: 'Telefone', icone: Phone },
]

type CampoCliente = 'nome' | 'email' | 'telefone' | 'cpf' | 'password' | 'confirm' | 'codigoEmail' | 'codigo'
type Erros = Partial<Record<CampoCliente, string>>

const CAMPOS_DO_PASSO: CampoCliente[][] = [['nome', 'email', 'telefone', 'cpf', 'password', 'confirm'], ['codigoEmail'], ['codigo']]
const ID_DO_CAMPO: Record<CampoCliente, string> = {
  nome: 'nome',
  email: 'email',
  telefone: 'telefone',
  cpf: 'cpf',
  password: 'senha',
  confirm: 'confirmar-senha',
  codigoEmail: 'codigo-email',
  codigo: 'codigo-telefone',
}
const CAMPO_DO_SERVIDOR: Record<string, CampoCliente> = {
  nome: 'nome',
  email: 'email',
  telefone: 'telefone',
  cpf: 'cpf',
  password: 'password',
  emailVerificationToken: 'codigoEmail',
  verificationToken: 'codigo',
}
const passoDoCampo = (c: CampoCliente) => CAMPOS_DO_PASSO.findIndex((lista) => lista.includes(c))

type ChecagemEmail =
  | { valor: string; status: 'verificando' | 'ok' | 'falhou' }
  | { valor: string; status: 'invalido'; mensagem: string }

function validarCpf(valor: string): string | null {
  const digitos = cpfDigitos(valor)
  if (!digitos) return 'Informe seu CPF.'
  if (digitos.length < 11) return 'CPF incompleto: são 11 números.'
  return cpfValido(valor) ? null : 'CPF inválido. Confira os números.'
}

const semCampo = (campo: CampoCliente) => (erros: Erros) => {
  if (!erros[campo]) return erros
  const copia = { ...erros }
  delete copia[campo]
  return copia
}

/**
 * Auto-cadastro do cliente, no mesmo padrão do cadastro de barbearia: dados com
 * validação em cada campo → confirmação do e-mail por código → confirmação do
 * telefone → conta criada e logada.
 */
export function ClienteRegisterPage() {
  const navigate = useNavigate()
  const setCliente = useAuthStore((s) => s.setCliente)
  const qc = useQueryClient()

  const [passo, setPasso] = useState(0)
  const [direcao, setDirecao] = useState(1)
  const [liberado, setLiberado] = useState(0)
  const [form, setForm] = useState({ nome: '', email: '', telefone: '', cpf: '', password: '', confirm: '' })
  const [emailToken, setEmailToken] = useState<string | null>(null)
  const [telefoneToken, setTelefoneToken] = useState<string | null>(null)
  const [emailEnviado, setEmailEnviado] = useState<{ email: string; em: number } | null>(null)
  const [telefoneEnviado, setTelefoneEnviado] = useState<{ telefone: string; em: number } | null>(null)
  const [checagemEmail, setChecagemEmail] = useState<ChecagemEmail | null>(null)
  const [operadora, setOperadora] = useState<PhoneCarrier>('nao_informada')

  const [tocados, setTocados] = useState<Set<CampoCliente>>(() => new Set())
  const [tentou, setTentou] = useState<Set<number>>(() => new Set())
  const [tremor, setTremor] = useState(0)
  const [errosServidor, setErrosServidor] = useState<Erros>({})
  const [erroGeral, setErroGeral] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [verificacaoOcupada, setVerificacaoOcupada] = useState(false)

  const { data: phoneConfig } = useQuery({ queryKey: ['phone-verification', 'config'], queryFn: fetchPhoneVerificationConfig })
  const phoneVerifier = useMemo(
    () =>
      phoneConfig
        ? criarPhoneVerifier(
            phoneConfig,
            { send: sendPhoneVerificationCode, verify: verifyPhoneVerificationCode, diagnostic: reportPhoneVerificationDiagnostic },
            { recaptchaContainerId: RECAPTCHA_CONTAINER_ID, carrier: operadora },
          )
        : null,
    [phoneConfig, operadora],
  )

  const emailLimpo = form.email.trim().toLowerCase()

  // Depois do formato ok no navegador, o servidor confere RFC + DNS e se o e-mail já tem conta aqui.
  useEffect(() => {
    if (validarEmail(emailLimpo)) {
      setChecagemEmail(null)
      return
    }
    setChecagemEmail({ valor: emailLimpo, status: 'verificando' })
    let cancelado = false
    const id = setTimeout(() => {
      checkEmailCliente(emailLimpo)
        .then(() => {
          if (!cancelado) setChecagemEmail({ valor: emailLimpo, status: 'ok' })
        })
        .catch((e) => {
          if (cancelado) return
          const mensagem = e instanceof ApiError && e.status === 422 ? e.errors?.email?.[0] : undefined
          // Falha de rede/limite não bloqueia: o cadastro revalida no servidor.
          setChecagemEmail(mensagem ? { valor: emailLimpo, status: 'invalido', mensagem } : { valor: emailLimpo, status: 'falhou' })
        })
    }, 600)
    return () => {
      cancelado = true
      clearTimeout(id)
    }
  }, [emailLimpo])
  const chkEmail = checagemEmail?.valor === emailLimpo ? checagemEmail : null

  const errosLocais: Record<CampoCliente, string | null> = {
    nome: validarNome(form.nome),
    email: validarEmail(form.email) ?? (chkEmail?.status === 'invalido' ? chkEmail.mensagem : null),
    telefone: validarTelefone(form.telefone),
    cpf: validarCpf(form.cpf),
    password: validarSenha(form.password),
    confirm: validarConfirmacao(form.password, form.confirm),
    codigoEmail: emailToken ? null : 'Confirme seu e-mail para continuar.',
    codigo: telefoneToken ? null : 'Confirme seu telefone para criar a conta.',
  }

  function erroDe(campo: CampoCliente): string | null {
    const doServidor = errosServidor[campo]
    if (doServidor) return doServidor
    const local = errosLocais[campo]
    if (!local) return null
    // E-mail recusado pelo servidor (DNS, já cadastrado) aparece na hora.
    if (campo === 'email' && chkEmail?.status === 'invalido') return local
    return tocados.has(campo) || tentou.has(passoDoCampo(campo)) ? local : null
  }
  const valido = (campo: CampoCliente) => !errosServidor[campo] && !errosLocais[campo]

  function alterar(campo: keyof typeof form, valor: string) {
    setForm((f) => ({ ...f, [campo]: valor }))
    setErroGeral(null)
    setErrosServidor(semCampo(campo))
  }
  const tocar = (campo: CampoCliente) => setTocados((t) => (t.has(campo) ? t : new Set(t).add(campo)))

  const ir = useCallback(
    (destino: number) => {
      setDirecao(destino > passo ? 1 : -1)
      setPasso(destino)
      setLiberado((l) => Math.max(l, destino))
      setErroGeral(null)
    },
    [passo],
  )

  function focar(campo: CampoCliente | undefined) {
    if (campo) window.setTimeout(() => document.getElementById(ID_DO_CAMPO[campo])?.focus(), 30)
  }

  function avancar() {
    if (enviando || verificacaoOcupada) return
    if (passo === 0 && chkEmail?.status === 'verificando') return
    setTentou((t) => new Set(t).add(passo))
    const invalidos = CAMPOS_DO_PASSO[passo].filter((c) => errosServidor[c] || errosLocais[c])
    if (invalidos.length) {
      setTremor((n) => n + 1)
      focar(invalidos[0])
      return
    }
    if (passo < PASSOS.length - 1) ir(passo + 1)
    else void criarConta()
  }

  async function criarConta() {
    if (!emailToken || !telefoneToken) return
    setEnviando(true)
    setErroGeral(null)
    try {
      const snapshot = authSnapshot('cliente')
      const { token, cliente } = await registrarCliente({
        nome: form.nome.trim(),
        email: emailLimpo,
        telefone: form.telefone,
        cpf: cpfDigitos(form.cpf),
        password: form.password,
        verificationToken: telefoneToken,
        emailVerificationToken: emailToken,
      })
      // Sessão que entra começa com cache limpo (keys não são tenant-scoped).
      qc.clear()
      if (!await setCliente(token, cliente, snapshot)) throw new Error('A sessão mudou. Entre novamente.')
      navigate('/conta', { replace: true })
    } catch (e) {
      const porCampo: Erros = {}
      if (e instanceof ApiError && e.errors) {
        for (const [chave, mensagens] of Object.entries(e.errors)) {
          const campo = CAMPO_DO_SERVIDOR[chave]
          if (campo && mensagens[0] && !porCampo[campo]) porCampo[campo] = mensagens[0]
        }
      }
      const campos = (Object.keys(porCampo) as CampoCliente[]).sort((a, b) => passoDoCampo(a) - passoDoCampo(b))
      if (campos.length) {
        // Leva direto ao campo com problema, com a mensagem no próprio input.
        if (porCampo.codigoEmail) setEmailToken(null)
        if (porCampo.codigo) setTelefoneToken(null)
        setErrosServidor(porCampo)
        const destino = passoDoCampo(campos[0])
        setTentou((t) => new Set(t).add(destino))
        setTremor((n) => n + 1)
        if (destino !== passo) ir(destino)
        focar(campos[0])
      } else {
        setErroGeral(mensagemGeral(e, 'Não foi possível criar a conta. Tente novamente.'))
      }
      setEnviando(false)
    }
  }

  const sugestao = sugestaoEmail(form.email)
  const verificandoEmail = passo === 0 && chkEmail?.status === 'verificando'
  const ocupado = enviando || verificacaoOcupada

  return (
    <AuthLayout arteSubtitulo="Área do cliente">
      <MotionConfig reducedMotion="user">
        <div className="font-display text-[26px] text-ink">Criar conta</div>
        <div className="mt-1.5 mb-6 text-muted-foreground">Agende e acompanhe tudo pelo app.</div>

        <Stepper passos={PASSOS} atual={passo} liberado={liberado} onIr={ir} bloqueado={ocupado} />

        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            avancar()
          }}
        >
          <AnimatePresence initial={false}>
            {erroGeral && (
              <motion.div
                role="alert"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="mb-4 flex gap-2.5 rounded-lg border border-red-soft/40 bg-red-soft/10 p-3 text-[13px] text-red-soft">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  {erroGeral}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait" initial={false} custom={direcao}>
            <motion.div
              key={passo}
              custom={direcao}
              variants={{
                entra: (d: number) => ({ opacity: 0, x: d * 24 }),
                fica: { opacity: 1, x: 0 },
                sai: (d: number) => ({ opacity: 0, x: d * -24 }),
              }}
              initial="entra"
              animate="fica"
              exit="sai"
              transition={{ duration: 0.22, ease: 'easeOut' }}
            >
              {passo === 0 && (
                <div className="space-y-4">
                  <Campo id="nome" label="Nome" erro={erroDe('nome')} valido={valido('nome')} tremor={tremor}>
                    {(p) => (
                      <Input
                        {...p}
                        autoFocus
                        autoComplete="name"
                        placeholder="Como você se chama"
                        value={form.nome}
                        onChange={(e) => alterar('nome', e.target.value)}
                        onBlur={() => tocar('nome')}
                      />
                    )}
                  </Campo>

                  <Campo
                    id="email"
                    label="E-mail"
                    erro={erroDe('email')}
                    valido={valido('email') && chkEmail?.status === 'ok'}
                    carregando={chkEmail?.status === 'verificando'}
                    tremor={tremor}
                    extra={
                      <AnimatePresence>
                        {sugestao && (
                          <motion.button
                            type="button"
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            onClick={() => {
                              setEmailToken(null)
                              alterar('email', sugestao)
                            }}
                            className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-[12px] text-gold hover:bg-gold/20"
                          >
                            <Sparkles className="size-3.5" />
                            <span>
                              Você quis dizer <b className="font-semibold">{sugestao}</b>?
                            </span>
                          </motion.button>
                        )}
                      </AnimatePresence>
                    }
                  >
                    {(p) => (
                      <Input
                        {...p}
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="voce@exemplo.com"
                        value={form.email}
                        onChange={(e) => {
                          const novo = e.target.value.replace(/\s/g, '')
                          // Outro e-mail exige nova confirmação.
                          if (novo.trim().toLowerCase() !== emailLimpo) setEmailToken(null)
                          alterar('email', novo)
                        }}
                        onBlur={() => tocar('email')}
                      />
                    )}
                  </Campo>

                  <Campo id="telefone" label="Telefone" erro={erroDe('telefone')} valido={valido('telefone')} tremor={tremor}>
                    {(p) => (
                      <Input
                        {...p}
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        maxLength={PHONE_MAX_LENGTH}
                        placeholder="(11) 90000-0000"
                        value={form.telefone}
                        onChange={(e) => {
                          const novo = formatarTelefone(e.target.value)
                          if (novo !== form.telefone) setTelefoneToken(null) // outro número exige nova verificação
                          alterar('telefone', novo)
                        }}
                        onBlur={() => tocar('telefone')}
                      />
                    )}
                  </Campo>

                  <Campo
                    id="cpf"
                    label="CPF"
                    erro={erroDe('cpf')}
                    valido={valido('cpf')}
                    tremor={tremor}
                    dica="Necessário para pagamentos via PIX."
                  >
                    {(p) => (
                      <Input
                        {...p}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="000.000.000-00"
                        value={form.cpf}
                        onChange={(e) => alterar('cpf', formatarCpf(e.target.value))}
                        onBlur={() => tocar('cpf')}
                      />
                    )}
                  </Campo>

                  <Campo
                    id="senha"
                    label="Senha"
                    erro={erroDe('password')}
                    tremor={tremor}
                    semIcone
                    extra={<ForcaSenha senha={form.password} />}
                  >
                    {(p) => (
                      <PasswordInput
                        {...p}
                        autoComplete="new-password"
                        value={form.password}
                        onChange={(e) => alterar('password', e.target.value)}
                        onBlur={() => tocar('password')}
                      />
                    )}
                  </Campo>

                  <Campo
                    id="confirmar-senha"
                    label="Confirmar senha"
                    erro={erroDe('confirm')}
                    tremor={tremor}
                    semIcone
                    extra={
                      <AnimatePresence>
                        {form.confirm && valido('confirm') && (
                          <motion.p
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            className="flex items-center gap-1 overflow-hidden pt-1.5 text-[12px] text-green"
                          >
                            <Check className="size-3.5" strokeWidth={3} /> As senhas conferem
                          </motion.p>
                        )}
                      </AnimatePresence>
                    }
                  >
                    {(p) => (
                      <PasswordInput
                        {...p}
                        autoComplete="new-password"
                        value={form.confirm}
                        onChange={(e) => alterar('confirm', e.target.value)}
                        onBlur={() => tocar('confirm')}
                      />
                    )}
                  </Campo>
                </div>
              )}

              {passo === 1 && (
                <VerificacaoCodigo
                  tipo="email"
                  icone={<MailCheck className="size-5" />}
                  rotulo="Vamos confirmar o e-mail"
                  destino={emailLimpo}
                  canal="e-mail"
                  pronto
                  enviar={() => sendEmailCodeCliente(emailLimpo)}
                  confirmar={(codigo) => verifyEmailCodeCliente(emailLimpo, codigo)}
                  traduzirErro={mensagemGeral}
                  verificado={!!emailToken}
                  onVerificado={(token) => {
                    setEmailToken(token)
                    setErrosServidor(semCampo('codigoEmail'))
                  }}
                  onAlterar={() => {
                    ir(0)
                    window.setTimeout(() => document.getElementById('email')?.focus(), 300)
                  }}
                  tituloVerificado="E-mail confirmado"
                  erroExterno={erroDe('codigoEmail')}
                  tremor={tremor}
                  onOcupado={setVerificacaoOcupada}
                  enviadoEm={emailEnviado?.email === emailLimpo ? emailEnviado.em : null}
                  onEnviado={(em) => setEmailEnviado({ email: emailLimpo, em })}
                  dicaCodigo="Não achou? Confira a caixa de spam ou promoções."
                />
              )}

              {passo === 2 && (
                <EtapaTelefone
                  telefone={form.telefone}
                  config={phoneConfig}
                  verifier={phoneVerifier}
                  canal={phoneConfig ? rotuloCanal(phoneConfig.channel) : 'SMS'}
                  operadora={operadora}
                  onOperadora={setOperadora}
                  verificado={!!telefoneToken}
                  onVerificado={(token) => {
                    setTelefoneToken(token)
                    setErrosServidor(semCampo('codigo'))
                  }}
                  onAlterarNumero={() => {
                    ir(0)
                    window.setTimeout(() => document.getElementById('telefone')?.focus(), 300)
                  }}
                  erroExterno={erroDe('codigo')}
                  tremor={tremor}
                  onOcupado={setVerificacaoOcupada}
                  enviadoEm={telefoneEnviado?.telefone === form.telefone ? telefoneEnviado.em : null}
                  onEnviado={(em) => setTelefoneEnviado({ telefone: form.telefone, em })}
                />
              )}
            </motion.div>
          </AnimatePresence>

          <div className="mt-6 flex gap-2.5">
            {passo > 0 && (
              <Button type="button" variant="outline" className="h-11" onClick={() => ir(passo - 1)} disabled={ocupado}>
                <ArrowLeft className="size-4" />
                Voltar
              </Button>
            )}
            <Button
              type="submit"
              disabled={ocupado || verificandoEmail}
              aria-busy={enviando || verificandoEmail || undefined}
              className="h-11 flex-1 bg-gold text-primary-foreground hover:bg-gold-hover"
            >
              {enviando ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Criando conta…
                </>
              ) : verificandoEmail ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Verificando e-mail…
                </>
              ) : passo < PASSOS.length - 1 ? (
                <>
                  Continuar
                  <ArrowRight className="size-4" />
                </>
              ) : (
                'Criar conta'
              )}
            </Button>
          </div>

          {passo === 0 && <GoogleButton />}

          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
            Já tem conta?{' '}
            <Link to="/login" className="font-semibold text-gold">
              Entrar
            </Link>
          </p>
        </form>
      </MotionConfig>
    </AuthLayout>
  )
}
