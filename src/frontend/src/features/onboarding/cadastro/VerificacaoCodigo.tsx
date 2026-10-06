import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, Check, Loader2, Pencil, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CodigoOtp } from './CodigoOtp'
import { useContagem, useTremor } from './hooks'
import { CODIGO_TAMANHO } from './validacao'

const ESPERA_REENVIO = 60

export interface VerificacaoCodigoProps {
  /** Prefixo dos ids ("telefone", "email"). */
  tipo: string
  icone: ReactNode
  /** Ex.: "Vamos confirmar o número". */
  rotulo: string
  /** Para onde o código vai (já formatado/mascarado). */
  destino: string
  /** Ex.: "WhatsApp", "SMS", "e-mail". */
  canal: string
  /** O envio já pode ser feito (ex.: provider carregado). */
  pronto: boolean
  enviar: () => Promise<unknown>
  confirmar: (codigo: string) => Promise<{ verified: boolean; verificationToken: string }>
  traduzirErro: (erro: unknown, padrao: string) => string
  verificado: boolean
  onVerificado: (token: string) => void
  onAlterar: () => void
  tituloVerificado: string
  /** Erro vindo do formulário (ex.: tentou avançar sem verificar). */
  erroExterno: string | null
  tremor: number
  onOcupado: (ocupado: boolean) => void
  /** Quando o último código foi enviado (fica no formulário para sobreviver a idas e voltas). */
  enviadoEm: number | null
  onEnviado: (quando: number) => void
  /** Conteúdo antes do botão de envio (ex.: operadora). */
  antesDoEnvio?: ReactNode
  /** Dica abaixo das caixas (ex.: "Confira o spam"). */
  dicaCodigo?: ReactNode
}

/** Confirmação por código: enviar → digitar nas caixas → confirmado. Usada para telefone e e-mail. */
export function VerificacaoCodigo({
  tipo,
  icone,
  rotulo,
  destino,
  canal,
  pronto,
  enviar: enviarCodigo,
  confirmar,
  traduzirErro,
  verificado,
  onVerificado,
  onAlterar,
  tituloVerificado,
  erroExterno,
  tremor,
  onOcupado,
  enviadoEm,
  onEnviado,
  antesDoEnvio,
  dicaCodigo,
}: VerificacaoCodigoProps) {
  const [codigo, setCodigo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [verificando, setVerificando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [tremorLocal, setTremorLocal] = useState(0)
  const restante = useContagem(ESPERA_REENVIO, enviadoEm)
  const erroVisivel = erro ?? (enviadoEm === null || codigo.length === 0 ? erroExterno : null)
  const controles = useTremor(tremor + tremorLocal, !!erroVisivel && enviadoEm === null)
  const descricaoId = `ob-codigo-${tipo}-desc`

  useEffect(() => {
    onOcupado(enviando || verificando)
  }, [enviando, verificando, onOcupado])

  async function enviar() {
    if (!pronto || enviando) return
    setErro(null)
    setEnviando(true)
    try {
      await enviarCodigo()
      onEnviado(Date.now())
      setCodigo('')
    } catch (e) {
      setErro(traduzirErro(e, 'Não foi possível enviar o código. Tente novamente.'))
      setTremorLocal((t) => t + 1)
    } finally {
      setEnviando(false)
    }
  }

  async function verificar(valor = codigo) {
    if (verificando) return
    if (valor.length < CODIGO_TAMANHO) {
      setErro(`Digite os ${CODIGO_TAMANHO} dígitos do código.`)
      setTremorLocal((t) => t + 1)
      return
    }
    setErro(null)
    setVerificando(true)
    try {
      const r = await confirmar(valor)
      if (r.verified) {
        onVerificado(r.verificationToken)
        return
      }
      // Código errado pode vir como 200 { verified:false }, sem exceção.
      setErro('Código incorreto. Confira e digite novamente.')
      setCodigo('')
      setTremorLocal((t) => t + 1)
    } catch (e) {
      setErro(traduzirErro(e, 'Código inválido. Verifique e tente novamente.'))
      setCodigo('')
      setTremorLocal((t) => t + 1)
    } finally {
      setVerificando(false)
    }
  }

  return (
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
          <p className="mt-4 font-display text-xl text-ink">{tituloVerificado}</p>
          <p className="mt-1 max-w-full truncate text-[13px] text-muted-foreground">{destino} confirmado. Pode continuar.</p>
        </motion.div>
      ) : (
        <motion.div key="verificar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-5">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-1/60 p-3.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gold/10 text-gold">{icone}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] text-muted-2">{rotulo}</div>
              <div className="truncate font-mono text-[15px] text-ink">{destino}</div>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={onAlterar} disabled={enviando || verificando}>
              <Pencil className="size-3.5" />
              Alterar
            </Button>
          </div>

          {enviadoEm === null ? (
            <motion.div animate={controles} className="space-y-4">
              {antesDoEnvio}
              <MensagemErro texto={erroVisivel} />
              <Button
                type="button"
                onClick={enviar}
                disabled={!pronto || enviando}
                className="h-10 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
              >
                {enviando || !pronto ? <Loader2 className="size-4 animate-spin" /> : null}
                {enviando ? 'Enviando código…' : `Enviar código por ${canal}`}
              </Button>
            </motion.div>
          ) : (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
              <p className="text-center text-[13px] leading-5 text-muted-foreground" id={descricaoId}>
                Digite o código de {CODIGO_TAMANHO} dígitos que enviamos por <b className="text-ink">{canal}</b>.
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
                descricaoId={descricaoId}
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
                    Reenviar em {Math.floor(restante / 60)}:{String(restante % 60).padStart(2, '0')}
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
                {dicaCodigo && <div className="mt-1 text-[11.5px] text-muted-2">{dicaCodigo}</div>}
              </div>
            </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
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
