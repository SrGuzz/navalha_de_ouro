import { DayPicker } from 'react-day-picker'
import { ptBR } from 'date-fns/locale'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Calendário (react-day-picker) tematizado com os tokens do projeto.
 *
 * Só as classes: o comportamento — navegação por teclado, semântica de grade,
 * botão desabilitado nos dias bloqueados — vem da biblioteca.
 *
 * Os estados (hoje / selecionado / bloqueado) são marcados pela lib como
 * `data-*` na CÉLULA (`<td>`), não no botão; por isso o estilo desce por
 * seletor de filho em vez de ir direto em `day_button`.
 */
export function Calendar({
  className,
  classNames,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      locale={ptBR}
      showOutsideDays
      className={cn('relative p-3', className)}
      classNames={{
        months: 'flex flex-col gap-3',
        month: 'flex flex-col gap-3',
        month_caption: 'flex h-8 items-center justify-center',
        caption_label: 'text-[13px] font-semibold capitalize',
        nav: 'pointer-events-none absolute inset-x-3 top-3 flex h-8 items-center justify-between',
        button_previous:
          'pointer-events-auto flex size-7 items-center justify-center rounded-md border border-border text-foreground/70 hover:border-gold hover:text-gold disabled:opacity-30',
        button_next:
          'pointer-events-auto flex size-7 items-center justify-center rounded-md border border-border text-foreground/70 hover:border-gold hover:text-gold disabled:opacity-30',
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday: 'w-9 text-[10.5px] font-semibold uppercase text-muted-2',
        week: 'mt-1 flex w-full',
        day: cn(
          'p-0',
          // Hoje fica sempre em negrito; o texto dourado só quando NÃO está
          // selecionado — senão seria dourado sobre o fundo dourado do
          // selecionado e o número sumiria.
          '[&[data-today]>button]:font-bold',
          '[&[data-today]:not([data-selected])>button]:text-gold',
          '[&[data-outside]>button]:text-faint [&[data-outside]>button]:opacity-50',
          '[&[data-selected]>button]:bg-gold [&[data-selected]>button]:font-bold [&[data-selected]>button]:text-primary-foreground',
          '[&[data-selected]>button]:hover:bg-gold',
          // Dia bloqueado: riscado, apagado e sem resposta ao mouse — a
          // barbearia não abre, ou o barbeiro não atende nesse dia.
          '[&[data-disabled]>button]:cursor-default [&[data-disabled]>button]:text-[#4a4a4a]',
          '[&[data-disabled]>button]:line-through [&[data-disabled]>button]:hover:bg-transparent',
        ),
        day_button:
          'flex size-9 items-center justify-center rounded-md text-[12.5px] text-foreground/85 hover:bg-surface-3',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation, ...rest }) =>
          orientation === 'left' ? (
            <ChevronLeftIcon className="size-4" {...rest} />
          ) : (
            <ChevronRightIcon className="size-4" {...rest} />
          ),
      }}
      {...props}
    />
  )
}
