import { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { useTremor } from './hooks'

interface CodigoOtpProps {
  tamanho: number
  valor: string
  onChange: (valor: string) => void
  /** Chamado quando todos os dígitos são preenchidos (digitando ou colando). */
  onCompleto?: (valor: string) => void
  erro?: boolean
  sucesso?: boolean
  desabilitado?: boolean
  tremor?: number
  descricaoId?: string
}

/** Caixas de código: avança sozinho, aceita colar o código inteiro e o preenchimento do SMS. */
export function CodigoOtp({ tamanho, valor, onChange, onCompleto, erro, sucesso, desabilitado, tremor = 0, descricaoId }: CodigoOtpProps) {
  const refs = useRef<Array<HTMLInputElement | null>>([])
  const controles = useTremor(tremor, !!erro)
  const digitos = Array.from({ length: tamanho }, (_, i) => valor[i] ?? '')

  useEffect(() => {
    refs.current[0]?.focus()
  }, [])

  // Depois de um erro, volta para o começo para facilitar redigitar.
  useEffect(() => {
    if (tremor > 0 && erro) refs.current[Math.min(valor.length, tamanho - 1)]?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tremor])

  function aplicar(novo: string, foco: number) {
    const limpo = novo.replace(/\D/g, '').slice(0, tamanho)
    onChange(limpo)
    refs.current[Math.min(foco, tamanho - 1)]?.focus()
    if (limpo.length === tamanho) onCompleto?.(limpo)
  }

  function aoDigitar(i: number, texto: string) {
    const numeros = texto.replace(/\D/g, '')
    if (!numeros) return
    // Vários dígitos de uma vez (colar ou preenchimento automático do SMS).
    if (numeros.length > 1) {
      const base = numeros.length >= tamanho ? '' : valor.slice(0, i)
      aplicar(base + numeros, (base + numeros).length)
      return
    }
    const lista = digitos.slice()
    lista[i] = numeros
    aplicar(lista.join('').slice(0, Math.max(i + 1, valor.length)), i + 1)
  }

  function aoTeclar(i: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      e.preventDefault()
      if (digitos[i]) {
        aplicar(valor.slice(0, i) + valor.slice(i + 1), i)
      } else if (i > 0) {
        aplicar(valor.slice(0, i - 1) + valor.slice(i), i - 1)
      }
    } else if (e.key === 'ArrowLeft' && i > 0) {
      e.preventDefault()
      refs.current[i - 1]?.focus()
    } else if (e.key === 'ArrowRight' && i < tamanho - 1) {
      e.preventDefault()
      refs.current[i + 1]?.focus()
    }
  }

  return (
    <motion.div animate={controles} className="flex justify-center gap-2 sm:gap-2.5" role="group" aria-label="Código de verificação">
      {digitos.map((d, i) => (
        <motion.input
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          value={d}
          onChange={(e) => aoDigitar(i, e.target.value)}
          onKeyDown={(e) => aoTeclar(i, e)}
          onPaste={(e) => {
            e.preventDefault()
            aplicar(e.clipboardData.getData('text'), tamanho)
          }}
          onFocus={(e) => e.target.select()}
          disabled={desabilitado}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={i === 0 ? tamanho : 1}
          aria-label={`Dígito ${i + 1} de ${tamanho}`}
          aria-invalid={erro || undefined}
          aria-describedby={descricaoId}
          animate={d ? { scale: [1, 1.08, 1] } : { scale: 1 }}
          transition={{ duration: 0.18 }}
          className={cn(
            'size-11 rounded-xl border bg-surface-1/70 text-center font-mono text-xl text-ink caret-gold transition-colors outline-none sm:size-12',
            'focus:border-gold focus:ring-3 focus:ring-gold/25 disabled:opacity-60',
            erro ? 'border-red-soft/70' : sucesso ? 'border-green/70 text-green' : d ? 'border-gold/50' : 'border-border',
          )}
        />
      ))}
    </motion.div>
  )
}
