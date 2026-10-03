import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Primitivas das telas ilustrativas do produto (janela do navegador, celular,
 * selos de status, avatar). São desenhos em HTML — leves, nítidos em qualquer
 * densidade de tela e legíveis por leitor de tela quando necessário.
 */

export function MockWindow({
  url,
  children,
  className,
}: {
  url: string
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0d0e11] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.02)_inset]',
        className,
      )}
    >
      <div className="flex items-center gap-3 border-b border-white/[0.07] bg-[#121317] px-4 py-2.5">
        <div className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-white/[0.12]" />
          <span className="size-2.5 rounded-full bg-white/[0.12]" />
          <span className="size-2.5 rounded-full bg-white/[0.12]" />
        </div>
        <div className="mx-auto flex min-w-0 items-center gap-1.5 rounded-md bg-white/[0.04] px-3 py-1 text-[11px] text-[#8b8e96]">
          <Lock className="size-3 shrink-0 text-[#6f9f84]" aria-hidden />
          <span className="truncate">{url}</span>
        </div>
        <div className="w-[42px]" aria-hidden />
      </div>
      {children}
    </div>
  )
}

export function MockPhone({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'relative mx-auto w-[272px] rounded-[42px] border border-white/[0.12] bg-[#0b0c0f] p-2.5 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.9)]',
        className,
      )}
    >
      <div className="relative h-[540px] overflow-hidden rounded-[33px] bg-[#111215]">
        <div className="absolute top-2 left-1/2 z-10 h-[22px] w-[86px] -translate-x-1/2 rounded-full bg-black" aria-hidden />
        {children}
      </div>
    </div>
  )
}

export type Tom = 'gold' | 'green' | 'amber' | 'blue' | 'neutral'

const TONS: Record<Tom, string> = {
  gold: 'border-status-confirmado-border/60 bg-status-confirmado-bg text-status-confirmado-text',
  green: 'border-status-concluido-border/60 bg-status-concluido-bg text-status-concluido-text',
  amber: 'border-status-aguardando-border/60 bg-status-aguardando-bg text-status-aguardando-text',
  blue: 'border-status-andamento-border/60 bg-status-andamento-bg text-status-andamento-text',
  neutral: 'border-white/10 bg-white/[0.04] text-[#a9abb1]',
}

/** Selo de status: sempre com texto (e ícone quando houver), nunca só a cor. */
export function Pill({ tom = 'neutral', icon, children, className }: { tom?: Tom; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap',
        TONS[tom],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  )
}

export function MockAvatar({ nome, className }: { nome: string; className?: string }) {
  const iniciais = nome
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-gradient-to-br from-[#2a2a2f] to-[#17181b] text-[10px] font-semibold text-[#d8d6cf]',
        className,
      )}
    >
      {iniciais}
    </span>
  )
}

/** Rótulo pequeno das telas (cabeçalho de bloco). */
export function MockLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('text-[10px] font-semibold tracking-[0.12em] text-[#7d8088] uppercase', className)}>{children}</div>
}
