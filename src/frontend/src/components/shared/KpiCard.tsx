import { cn } from '@/lib/utils'

interface KpiCardProps {
  label: string
  value: string
  delta?: string
  deltaTone?: 'positive' | 'neutral' | 'negative'
  valueTone?: 'default' | 'gold'
  className?: string
}

const deltaToneClass: Record<NonNullable<KpiCardProps['deltaTone']>, string> = {
  positive: 'text-green',
  neutral: 'text-muted-foreground',
  negative: 'text-red-soft',
}

export function KpiCard({ label, value, delta, deltaTone = 'neutral', valueTone = 'default', className }: KpiCardProps) {
  return (
    <div className={cn('rounded-xl border border-border bg-surface-2 p-4', className)}>
      <div className="mb-2 text-[11.5px] text-muted-foreground">{label}</div>
      <div className={cn('text-xl font-bold tracking-tight', valueTone === 'gold' ? 'text-gold' : 'text-ink')}>
        {value}
      </div>
      {delta && <div className={cn('mt-1.5 text-[11px]', deltaToneClass[deltaTone])}>{delta}</div>}
    </div>
  )
}
