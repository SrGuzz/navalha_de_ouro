import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Check, Loader2, Lock, Monitor, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'
import { COR_PADRAO, PALETA_SUGERIDA, normalizarCor, paletaDoSite, type ModoTema, type TemaSite } from '@/lib/tema'
import { useAparencia, useBarbearia, useUpdateAparencia } from './api'

const TEMAS: { id: TemaSite; titulo: string; texto: string; icone: typeof Moon }[] = [
  { id: 'escuro', titulo: 'Escuro', texto: 'Fundo preto, como hoje.', icone: Moon },
  { id: 'claro', titulo: 'Claro', texto: 'Fundo claro, leve e iluminado.', icone: Sun },
  { id: 'automatico', titulo: 'Automático', texto: 'Segue o modo do celular de cada cliente.', icone: Monitor },
]

/** Miniatura do site da barbearia com o tema e a cor aplicados (só nesta caixa). */
function PreviaDoSite({ modo, cor, nome }: { modo: ModoTema; cor: string; nome: string }) {
  const { vars } = paletaDoSite(modo, cor)
  const inicial = (nome.match(/[\p{L}\p{N}]/u)?.[0] ?? 'B').toUpperCase()
  return (
    <figure className="min-w-0 flex-1">
      <div
        data-tema={modo}
        style={{ ...(vars as CSSProperties), colorScheme: modo === 'claro' ? 'light' : 'dark' }}
        className="overflow-hidden rounded-xl border border-site-line bg-site-surface text-foreground"
      >
        <div className="flex items-center gap-2 border-b border-site-line px-3 py-2.5">
          <span className="flex size-7 items-center justify-center rounded-full border-[1.5px] border-gold bg-surface-1 font-display text-[13px] text-gold">
            {inicial}
          </span>
          <span className="truncate font-display text-[13px] tracking-wide text-ink uppercase">{nome}</span>
          <span className="ml-auto rounded-md bg-gold px-2 py-1 text-[10.5px] font-bold text-primary-foreground">Agendar</span>
        </div>
        <div className="space-y-2.5 bg-[repeating-linear-gradient(135deg,var(--hero-a)_0_10px,var(--hero-b)_10px_20px)] p-3">
          <div className="text-[13px] font-semibold text-ink">Escolha o dia</div>
          <div className="flex gap-1.5">
            {['SEX', 'SÁB', 'TER'].map((d, i) => (
              <div
                key={d}
                className={cn(
                  'w-11 rounded-lg border-[1.5px] py-1.5 text-center',
                  i === 0 ? 'border-gold bg-gold text-primary-foreground' : 'border-border bg-surface-2 text-foreground',
                )}
              >
                <div className={cn('text-[9px] font-semibold', i === 0 ? 'text-primary-foreground/70' : 'text-muted-2')}>{d}</div>
                <div className="text-[13px] font-bold">{16 + i}</div>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-gold/40 bg-gold-soft p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-ink-gold">Plano Ouro</span>
              <span className="text-[11px] text-gold">★ 5,0</span>
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">4× corte por mês</div>
          </div>
        </div>
      </div>
      <figcaption className="mt-1.5 text-center text-[11px] text-muted-foreground">Tema {modo}</figcaption>
    </figure>
  )
}

/**
 * Tema e cor de destaque do site da barbearia (recurso do Pro). A cor é livre:
 * os tons são ajustados sozinhos para nada ficar ilegível — a prévia mostra o
 * resultado antes de salvar. O painel continua no visual da AW Code.
 */
export function AparenciaTab() {
  const { data, isLoading, isError, error, refetch } = useAparencia()
  const { data: barbearia } = useBarbearia()
  const salvar = useUpdateAparencia()
  const [rascunho, setRascunho] = useState<{ tema: TemaSite; cor: string } | null>(null)
  const [hex, setHex] = useState<string | null>(null)

  if (isError) return <div className="max-w-160"><QueryError error={error} onRetry={() => refetch()} /></div>
  if (isLoading || !data) {
    return <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5 text-sm text-muted-foreground">Carregando…</div>
  }

  const atual = rascunho ?? { tema: data.tema, cor: data.corDestaque ?? COR_PADRAO }
  const permitido = data.permitido
  const nome = barbearia?.nome?.trim() || 'Sua barbearia'
  const modos: ModoTema[] = atual.tema === 'automatico' ? ['escuro', 'claro'] : [atual.tema]
  const ajustada = modos.some((m) => paletaDoSite(m, atual.cor).ajustada)
  const mudou = atual.tema !== data.tema || atual.cor !== (data.corDestaque ?? COR_PADRAO)
  const hexDigitado = hex ?? atual.cor

  function set(patch: Partial<{ tema: TemaSite; cor: string }>) {
    setRascunho({ ...atual, ...patch })
  }

  function onSalvar() {
    salvar.mutate(
      { tema: atual.tema, corDestaque: atual.cor === COR_PADRAO ? null : atual.cor },
      {
        onSuccess: () => {
          toast.success('Aparência do site salva.')
          setRascunho(null)
          setHex(null)
        },
      },
    )
  }

  return (
    <div className="max-w-200 space-y-4">
      {!permitido && (
        <div role="status" className="flex flex-wrap items-start gap-3 rounded-xl border border-gold/40 bg-gold/5 p-4">
          <Lock className="mt-0.5 size-4.5 flex-none text-gold" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold text-ink">Disponível no plano Pro</div>
            <p className="mt-0.5 text-[13px] text-foreground/80">
              Escolha tema claro ou escuro e a cor dos detalhes do site da sua barbearia. Hoje o site usa o visual padrão.
            </p>
          </div>
          <Button asChild size="sm">
            <Link to="/admin/faturas">Ver planos</Link>
          </Button>
        </div>
      )}

      <fieldset disabled={!permitido || salvar.isPending} className="space-y-4 disabled:opacity-60">
        <section className="rounded-xl border border-border bg-surface-2 p-4.5">
          <h2 className="text-[14px] font-bold">Tema do site</h2>
          <div role="radiogroup" aria-label="Tema do site" className="mt-3 grid gap-2 sm:grid-cols-3">
            {TEMAS.map((t) => {
              const Icone = t.icone
              const on = atual.tema === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set({ tema: t.id })}
                  className={cn(
                    'flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors',
                    on ? 'border-gold bg-gold/8' : 'border-border hover:border-gold/50',
                  )}
                >
                  <Icone className={cn('mt-0.5 size-4 flex-none', on ? 'text-gold' : 'text-muted-2')} aria-hidden />
                  <span>
                    <span className="block text-[13px] font-semibold">{t.titulo}</span>
                    <span className="block text-[11.5px] leading-snug text-muted-foreground">{t.texto}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-surface-2 p-4.5">
          <h2 className="text-[14px] font-bold">Cor dos detalhes</h2>
          <p className="mt-1 text-[12.5px] text-muted-foreground">Botões, dia selecionado, estrelas e destaques do site.</p>
          <div role="radiogroup" aria-label="Cores sugeridas" className="mt-3 flex flex-wrap gap-2">
            {PALETA_SUGERIDA.map((p) => {
              const on = atual.cor === p.cor
              return (
                <button
                  key={p.cor}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={p.nome}
                  title={p.nome}
                  onClick={() => {
                    set({ cor: p.cor })
                    setHex(null)
                  }}
                  className={cn('flex size-9 items-center justify-center rounded-full border-2', on ? 'border-foreground' : 'border-transparent')}
                  style={{ background: p.cor }}
                >
                  {on && <Check className="size-4 text-white mix-blend-difference" aria-hidden />}
                </button>
              )
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="cor-livre" className="text-[12.5px] font-semibold">
              Outra cor
            </label>
            <input
              id="cor-livre"
              type="color"
              value={atual.cor}
              onChange={(e) => {
                set({ cor: e.target.value })
                setHex(null)
              }}
              className="h-9 w-12 cursor-pointer rounded-md border border-border bg-transparent"
              aria-label="Escolher outra cor"
            />
            <Input
              aria-label="Código da cor"
              value={hexDigitado}
              onChange={(e) => {
                setHex(e.target.value)
                const valida = normalizarCor(e.target.value)
                if (valida) set({ cor: valida })
              }}
              className="w-28 font-mono text-[12.5px] uppercase"
              maxLength={7}
            />
          </div>
          {ajustada && (
            <p className="mt-2 text-[12px] text-muted-foreground">
              Ajustamos o tom da cor no site para manter tudo legível sobre o fundo — veja na prévia.
            </p>
          )}
        </section>
      </fieldset>

      <section aria-label="Prévia" className="rounded-xl border border-border bg-surface-2 p-4.5">
        <h2 className="mb-3 text-[14px] font-bold">Prévia do site</h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          {modos.map((m) => (
            <PreviaDoSite key={m} modo={m} cor={atual.cor} nome={nome} />
          ))}
        </div>
      </section>

      {permitido && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={onSalvar} disabled={!mudou || salvar.isPending} aria-busy={salvar.isPending || undefined}>
            {salvar.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Salvar aparência
          </Button>
          <Button
            variant="outline"
            disabled={salvar.isPending || (atual.tema === 'escuro' && atual.cor === COR_PADRAO)}
            onClick={() => {
              set({ tema: 'escuro', cor: COR_PADRAO })
              setHex(null)
            }}
          >
            Voltar ao padrão
          </Button>
        </div>
      )}
    </div>
  )
}
