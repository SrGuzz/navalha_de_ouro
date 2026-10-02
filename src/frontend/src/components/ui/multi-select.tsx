import * as React from 'react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { CheckIcon, ChevronDownIcon, SearchIcon, XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export type MultiSelectOption = {
  value: string
  label: string
  /** Texto de apoio exibido abaixo do rótulo na lista. */
  description?: string
}

/** Remove acentos e caixa para uma busca tolerante ("relatorio" acha "Relatórios"). */
function normalize(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

/**
 * Seleção múltipla: os itens escolhidos aparecem como chips (removíveis) e a
 * lista abre num Popover com busca e marcação — sem fechar a cada clique.
 * Controlado via `value`/`onChange` (array de valores), na ordem das opções.
 */
export function MultiSelect({
  options,
  value,
  onChange,
  placeholder = 'Selecione',
  searchPlaceholder = 'Buscar…',
  emptyText = 'Nada encontrado',
  className,
  id,
  'aria-labelledby': ariaLabelledBy,
}: {
  options: MultiSelectOption[]
  value: string[]
  onChange: (value: string[]) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  className?: string
  id?: string
  /** id do rótulo visível (o gatilho é uma div, então `htmlFor` não associa). */
  'aria-labelledby'?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [highlight, setHighlight] = React.useState(0)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)

  const selecionadas = options.filter((o) => value.includes(o.value))

  const filtered = React.useMemo(() => {
    const q = normalize(query.trim())
    if (!q) return options
    return options.filter((o) => normalize(`${o.label} ${o.value} ${o.description ?? ''}`).includes(q))
  }, [options, query])

  React.useEffect(() => {
    setHighlight((h) => Math.min(h, Math.max(filtered.length - 1, 0)))
  }, [filtered.length])

  React.useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${highlight}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [highlight])

  // Mantém a ordem das opções, independentemente da ordem dos cliques.
  function toggle(v: string) {
    const proximo = value.includes(v) ? value.filter((x) => x !== v) : [...value, v]
    onChange(options.map((o) => o.value).filter((x) => proximo.includes(x)))
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlight((h) => Math.min(h + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight((h) => Math.max(h - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const o = filtered[highlight]
      if (o) toggle(o.value)
    }
  }

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          setQuery('')
          setHighlight(0)
        }
      }}
    >
      <PopoverPrimitive.Trigger asChild>
        <div
          id={id}
          role="combobox"
          tabIndex={0}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-labelledby={ariaLabelledBy}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') && !open) {
              e.preventDefault()
              setOpen(true)
            }
          }}
          className={cn(
            'flex min-h-9 w-full cursor-pointer items-center gap-1.5 rounded-lg border border-input bg-transparent px-2 py-1.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50',
            className,
          )}
        >
          <div className="flex flex-1 flex-wrap gap-1.5">
            {selecionadas.length === 0 ? (
              <span className="px-1 text-muted-foreground">{placeholder}</span>
            ) : (
              selecionadas.map((o) => (
                <span
                  key={o.value}
                  className="inline-flex items-center gap-1 rounded-md border border-gold/30 bg-gold-soft py-0.5 pr-1 pl-2 text-xs font-medium text-ink-gold"
                >
                  {o.label}
                  <button
                    type="button"
                    aria-label={`Remover ${o.label}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(o.value)
                    }}
                    className="rounded-sm p-0.5 text-muted-foreground hover:bg-gold/15 hover:text-foreground"
                  >
                    <XIcon className="size-3" />
                  </button>
                </span>
              ))
            )}
          </div>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
        </div>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            inputRef.current?.focus()
          }}
          className="z-50 w-(--radix-popover-trigger-width) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95"
        >
          <div className="flex items-center gap-2 border-b border-border px-3">
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={searchPlaceholder}
              className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div ref={listRef} role="listbox" aria-multiselectable="true" className="max-h-60 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">{emptyText}</div>
            ) : (
              filtered.map((o, i) => {
                const marcado = value.includes(o.value)
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="option"
                    aria-selected={marcado}
                    data-idx={i}
                    onMouseMove={() => setHighlight(i)}
                    onClick={() => toggle(o.value)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm',
                      i === highlight && 'bg-accent text-accent-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-4 shrink-0 items-center justify-center rounded border',
                        marcado ? 'border-gold bg-gold text-primary-foreground' : 'border-input',
                      )}
                    >
                      {marcado && <CheckIcon className="size-3" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{o.label}</span>
                      {o.description && <span className="block truncate text-xs text-muted-foreground">{o.description}</span>}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
