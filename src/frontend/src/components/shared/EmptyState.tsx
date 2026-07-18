import type { LucideIcon } from 'lucide-react'
import { CalendarX2 } from 'lucide-react'
import type { ReactNode } from 'react'

interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  description?: string
  action?: ReactNode
}

export function EmptyState({ icon: Icon = CalendarX2, title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-surface-1 px-5 py-16 text-center">
      <div className="mx-auto mb-3.5 flex size-14 items-center justify-center rounded-full border border-border/80">
        <Icon className="size-5.5 text-muted-2" strokeWidth={1.6} />
      </div>
      <div className="font-display text-lg text-ink">{title}</div>
      {description && <div className="mt-1.5 mb-4.5 text-sm text-muted-foreground">{description}</div>}
      {action}
    </div>
  )
}
