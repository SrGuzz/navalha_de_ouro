import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, Check, Loader2, MessageSquareText, Pencil, RotateCw, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  mascararTelefone,
  mensagemErroFirebase,
  PHONE_CARRIERS,
  type PhoneCarrier,
  type PhoneVerificationConfig,
  type PhoneVerifier,
} from '@/lib/phoneVerification'
import { CodigoOtp } from './CodigoOtp'
import { useContagem, useTremor } from './hooks'
import { CODIGO_TAMANHO, mensagemGeral } from './validacao'

export const RECAPTCHA_CONTAINER_ID = 'onboarding-recaptcha'
const ESPERA_REENVIO = 60

interface EtapaTelefoneProps {
  telefone: string
  config: PhoneVerificationConfig | undefined
  verifier: PhoneVerifier | null
  canal: string
  operadora: PhoneCarrier
  onOperadora: (valor: PhoneCarrier) => void
  verificado: boolean
  onVerificado: (token: string) => void
  onAlterarNumero: () => void
  /** Erro vindo do formulário (ex.: tentou avançar sem verificar). */
  erroExterno: string | null
  tremor: number
  onOcupado: (ocupado: boolean) => void
  /** Quando o último código foi enviado (fica no formulário para sobreviver a idas e voltas). */
  enviadoEm: number | null
  onEnviado: (quando: number) => void
}

/** Verificação do telefone: enviar código → digitar nas caixas → confirmado. */
export function EtapaTelefone({
  telefone,
  config,
  verifier,
  canal,
  operadora,
  onOperadora,
  verificado,
  onVerificado,
  onAlterarNumero,
  erroExterno,
  tremor,
  onOcupado,
  enviadoEm,
  onEnviado,
}: EtapaTelefoneProps) {
  const [codigo, setCodigo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [verificando, setVerificando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [tremorLocal, setTremorLocal] = useState(0)
  const restante = useContagem(ESPERA_REENVIO, enviadoEm)
  const firebase = config?.provider === 'firebase'
  const erroVisivel = erro ?? (enviadoEm === null || codigo.length === 0 ? erroExterno : null)
  const tremorAtual = tremor + tremorLocal
  const controles = useTremor(tremorAtual, !!erroVisivel && enviadoEm === null)

  useEffect(() => {
    onOcupado(enviando || verificando)
  }, [enviando, verificando, onOcupado])

  function traduzir(e: unknown, padrao: string) {
    return firebase ? mensagemErroFirebase(e, padrao) : mensagemGeral(e, padrao)
  }

  async function enviar() {
    if (!verifier || enviando) return
    setErro(null)
    setEnviando(true)
    try {
      await verifier.enviar(telefone)
      onEnviado(Date.now())
      setCodigo('')
    } catch (e) {
      setErro(traduzir(e, 'Não foi possível enviar o código. Tente novamente.'))
      setTremorLocal((t) => t + 1)
    } finally {
      setEnviando(false)
    }
  }

  async function verificar(valor = codigo) {
    if (!verifier || verificando) return
    if (valor.length < CODIGO_TAMANHO) {
      setErro(`Digite os ${CODIGO_TAMANHO} dígitos do código.`)
      setTremorLocal((t) => t + 1)
      return
    }
    setErro(null)
    setVerificando(true)
    try {
      const r = await verifier.confirmar(telefone, valor)
      if (r.verified) {
        onVerificado(r.verificationToken)
        return
      }
      // Código errado pode vir como 200 { verified:false }, sem exceção.
      setErro('Código incorreto. Confira e digite novamente.')
      setCodigo('')
      setTremorLocal((t) => t + 1)
    } catch (e) {
      setErro(traduzir(e, 'Código inválido. Verifique e tente novamente.'))
      setCodigo('')
      setTremorLocal((t) => t + 1)
    } finally {
      setVerificando(false)
    }
  }

  return (
    <div className="space-y-5">
      <AnimatePresence mode="wait" initial={false}>
        {verificado ? (
          <motion.div
            key="verificado"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex flex-col items-center py-4 text-center"
          >
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 14 }}
              className="relative flex size-16 items-center justify-center rounded-full bg-green/15 text-green"
            >
              <motion.span
                aria-hidden
                className="absolute inset-0 rounded-full border-2 border-green"
                initial={{ scale: 1, opacity: 0.8 }}
                animate={{ scale: 1.6, opacity: 0 }}
                transition={{ duration: 0.9, ease: 'easeOut' }}
              />
              <Check className="size-8" strokeWidth={3} />
            </motion.span>
            <p className="mt-4 font-display text-xl text-ink">Telefone verificado</p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {mascararTelefone(telefone)} confirmado. Pode continuar.
            </p>
          </motion.div>
        ) : (
          <motion.div key="verificar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-5">
            <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-1/60 p-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gold/10 text-gold">
                {config?.channel === 'whatsapp' ? <MessageSquareText className="size-5" /> : <Smartphone className="size-5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[12px] text-muted-2">Vamos confirmar o número</div>
                <div className="font-mono text-[15px] text-ink">{mascararTelefone(telefone)}</div>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={onAlterarNumero} disabled={enviando || verificando}>
                <Pencil className="size-3.5" />
                Alterar
              </Button>
            </div>

            {enviadoEm === null ? (
              <motion.div animate={controles} className="space-y-4">
                {firebase && (
                  <div>
                    <Label className="mb-1.5 text-[12.5px] text-foreground/90">Operadora (opcional)</Label>
                    <Select value={operadora} onValueChange={(v) => onOperadora(v as PhoneCarrier)}>
                      <SelectTrigger className="h-10 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PHONE_CARRIERS.map((c) => (
                          <SelectItem key={c.value} value={c.value}>
                            {c.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-1.5 text-[11.5px] text-muted-2">
                      Ajuda a investigar falhas de entrega; não guardamos o número completo.
                    </p>
                  </div>
                )}
                <MensagemErro texto={erroVisivel} />
                <Button
                  type="button"
                  onClick={enviar}
                  disabled={!verifier || enviando}
                  className="h-10 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
                >
                  {enviando || !verifier ? <Loader2 className="size-4 animate-spin" /> : null}
                  {enviando ? 'Enviando código…' : `Enviar código por ${canal}`}
                </Button>
              </motion.div>
            ) : (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
                <p className="text-center text-[13px] leading-5 text-muted-foreground" id="ob-codigo-desc">
                  Digite o código de {CODIGO_TAMANHO} dígitos que enviamos por{' '}
                  <b className="text-ink">{canal}</b>.
                </p>
                <CodigoOtp
                  tamanho={CODIGO_TAMANHO}
                  valor={codigo}
                  onChange={(v) => {
                    setCodigo(v)
                    if (erro) setErro(null)
                  }}
                  onCompleto={(v) => void verificar(v)}
                  erro={!!erro}
                  desabilitado={verificando}
                  tremor={tremorLocal}
                  descricaoId="ob-codigo-desc"
                />
                <MensagemErro texto={erroVisivel} />
                <Button
                  type="button"
                  onClick={() => void verificar()}
                  disabled={verificando}
                  className="h-10 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
                >
                  {verificando && <Loader2 className="size-4 animate-spin" />}
                  {verificando ? 'Verificando…' : 'Verificar código'}
                </Button>
                <div className="text-center text-[12.5px] text-muted-foreground">
                  Não recebeu?{' '}
                  {restante > 0 ? (
                    <span className="tabular-nums">
                      Reenviar em 0:{String(restante).padStart(2, '0')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={enviar}
                      disabled={enviando || verificando}
                      className="inline-flex items-center gap-1 font-medium text-gold hover:underline disabled:opacity-60"
                    >
                      {enviando ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCw className="size-3.5" />}
                      {enviando ? 'Reenviando…' : 'Reenviar código'}
                    </button>
                  )}
                </div>
              </motion.div>
            )}

          </motion.div>
        )}
      </AnimatePresence>
      {/* Âncora do reCAPTCHA invisível do Firebase (no-op nos demais providers). */}
      <div id={RECAPTCHA_CONTAINER_ID} />
    </div>
  )
}

function MensagemErro({ texto }: { texto: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {texto && (
        <motion.p
          key={texto}
          role="alert"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="flex items-start justify-center gap-1.5 overflow-hidden text-center text-[12.5px] text-red-soft"
        >
          <AlertCircle className="mt-px size-4 shrink-0" />
          {texto}
        </motion.p>
      )}
    </AnimatePresence>
  )
}
