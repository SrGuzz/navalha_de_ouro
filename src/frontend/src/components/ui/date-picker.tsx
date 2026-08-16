import { useState } from 'react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { CalendarIcon } from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import { cn } from '@/lib/utils'
import type { Matcher } from 'react-day-picker'

/**
 * Campo de data em formato ISO (yyyy-MM-dd) com calendário em popover.
 *
 * Substitui o `<input type="date">` nativo, que só aceita min/max e não tem
 * como bloquear dias específicos — era por isso que dava para digitar um
 * domingo com a barbearia fechada.
 */
export function DatePicker({
  value,
  onChange,
  disabled,
  legenda,
  placeholder = 'Selecione a data',
  className,
  id,
}: {
  /** Data no formato yyyy-MM-dd. */
  value?: string
  onChange: (iso: string) => void
  /** Dias bloqueados — qualquer matcher do react-day-picker. */
  disabled?: Matcher | Matcher[]
  /** Texto de apoio abaixo do calendário (ex.: por que há dias bloqueados). */
  legenda?: string
  placeholder?: string
  className?: string
  id?: string
}) {
  const [aberto, setAberto] = useState(false)
  const selecionada = value ? parseISO(value) : undefined

  return (
    <PopoverPrimitive.Root open={aberto} onOpenChange={setAberto}>
      <PopoverPrimitive.Trigger asChild>
        <button
          id={id}
          type="button"
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-md border border-border bg-surface-3 px-3 text-left text-sm outline-none focus:border-gold',
            !selecionada && 'text-muted-foreground',
            className,
          )}
        >
          <CalendarIcon className="size-4 flex-none text-muted-foreground" />
          <span className="truncate">
            {selecionada ? format(selecionada, "EEE, d 'de' MMM 'de' yyyy", { locale: ptBR }) : placeholder}
          </span>
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          side="bottom"
          sideOffset={6}
          // Mantém distância das bordas da tela e nunca ultrapassa o espaço
          // disponível — sem isto o calendário "colava" no topo ao abrir para
          // cima e podia ficar cortado.
          collisionPadding={8}
          className="z-50 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl border border-border bg-surface-2 shadow-xl"
        >
          <Calendar
            mode="single"
            selected={selecionada}
            defaultMonth={selecionada}
            disabled={disabled}
            onSelect={(data) => {
              if (!data) return
              // format local (não toISOString): em UTC-3 o fuso jogaria a data
              // para o dia anterior.
              onChange(format(data, 'yyyy-MM-dd'))
              setAberto(false)
            }}
          />
          {legenda && (
            <p className="max-w-64 border-t border-border px-3 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
              {legenda}
            </p>
          )}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
