import { cn } from '@/lib/utils'

/** Marca AW Code: monograma + nome. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <span
        aria-hidden
        className="flex size-8 items-center justify-center rounded-[10px] border border-gold/50 bg-[linear-gradient(145deg,rgba(201,162,39,0.22),rgba(201,162,39,0.04))] text-[11px] font-bold tracking-[-0.06em] text-[#f0d27a] shadow-[0_0_24px_-6px_rgba(201,162,39,0.5)]"
      >
        AW
      </span>
      <span className="text-[15px] font-semibold tracking-[0.2em] text-[#f1eee6]">AW CODE</span>
    </span>
  )
}
