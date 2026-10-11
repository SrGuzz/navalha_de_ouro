import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Check, Loader2, Lock, Monitor, Moon, Plus, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AvisoAlteracoesNaoSalvas } from '@/components/shared/AvisoAlteracoesNaoSalvas'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'
import { COR_PADRAO, PALETA_SUGERIDA, normalizarCor, paletaCompleta, paletaDoSite, type ModoTema, type TemaSite } from '@/lib/tema'
import {
  useAparencia,
  useAplicarTema,
  useBarbearia,
  useCriarTema,
  useExcluirTema,
  useSalvarTema,
  type AparenciaConfig,
} from './api'

const TEMAS: { id: TemaSite; titulo: string; texto: string; icone: typeof Moon }[] = [
  { id: 'escuro', titulo: 'Escuro', texto: 'Fundo preto, como hoje.', icone: Moon },
  { id: 'claro', titulo: 'Claro', texto: 'Fundo claro, leve e iluminado.', icone: Sun },
  { id: 'automatico', titulo: 'Automático', texto: 'Segue o modo do celular de cada cliente.', icone: Monitor },
]

/** Seleção de um tema ainda não salvo ("Criar tema"). */
const NOVO = 'novo'

type Rascunho = { nome: string; tema: TemaSite; cor: string }

/** Miniatura do site da barbearia com o tema e a cor aplicados (só nesta caixa). */
function PreviaDoSite({ modo, cor, nome }: { modo: ModoTema; cor: string; nome: string }) {
  // Tudo explícito: a prévia não herda o modo nem a cor do painel.
  const vars = paletaCompleta(modo, cor)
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

/** Prévia pequena do cartão da galeria: fundo do tema e a cor dos detalhes. */
function Miniatura({ tema, cor }: { tema: TemaSite; cor: string }) {
  const modos: ModoTema[] = tema === 'automatico' ? ['escuro', 'claro'] : [tema]
  return (
    <div className="flex h-12 overflow-hidden rounded-lg border border-border" aria-hidden>
      {modos.map((m) => (
        <div
          key={m}
          data-tema={m}
          style={paletaCompleta(m, cor) as CSSProperties}
          className="flex flex-1 flex-col justify-between bg-[repeating-linear-gradient(135deg,var(--hero-a)_0_6px,var(--hero-b)_6px_12px)] p-1.5"
        >
          <span className="h-1.5 w-10 rounded-full bg-ink/60" />
          <span className="h-3 w-9 rounded bg-gold" />
        </div>
      ))}
    </div>
  )
}

function CartaoTema({
  nome,
  tema,
  cor,
  selecionado,
  noSite,
  onClick,
}: {
  nome: string
  tema: TemaSite
  cor: string
  selecionado: boolean
  noSite: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selecionado}
      onClick={onClick}
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors',
        selecionado ? 'border-gold bg-gold/8' : 'border-border hover:border-gold/50',
      )}
    >
      <Miniatura tema={tema} cor={cor} />
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-[13px] font-semibold">{nome}</span>
        {noSite && (
          <span className="ml-auto flex-none rounded-full bg-gold/15 px-2 py-0.5 text-[10.5px] font-bold text-ink-gold">No site</span>
        )}
      </span>
      <span className="text-[11.5px] text-muted-foreground">{TEMAS.find((t) => t.id === tema)?.titulo}</span>
    </button>
  )
}

/** "Tema 2", "Tema 3"… sem repetir um nome já salvo. */
function proximoNome(temas: AparenciaConfig['temas']): string {
  const usados = new Set(temas.map((t) => t.nome.toLowerCase()))
  for (let n = temas.length + 1; ; n++) if (!usados.has(`tema ${n}`)) return `Tema ${n}`
}

/**
 * Galeria de temas do site (recurso do Pro): o Tema padrão (o visual original,
 * fixo) e até 2 temas salvos. Salvar um tema não muda o site — só "Aplicar no
 * site" o coloca no ar, e o anterior continua salvo. A cor é livre: os tons
 * são ajustados sozinhos para nada ficar ilegível, e a prévia mostra o
 * resultado. O painel continua no visual da AW Code.
 */
export function AparenciaTab() {
  const { data, isLoading, isError, error, refetch } = useAparencia()
  const { data: barbearia } = useBarbearia()
  const criar = useCriarTema()
  const salvarTema = useSalvarTema()
  const aplicar = useAplicarTema()
  const excluir = useExcluirTema()
  // null = acompanha o tema que está no site.
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null)
  const [rascunho, setRascunho] = useState<Rascunho | null>(null)
  const [hex, setHex] = useState<string | null>(null)
  const [trocaPendente, setTrocaPendente] = useState<string | null>(null)
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false)

  if (isError) return <div className="max-w-160"><QueryError error={error} onRetry={() => refetch()} /></div>
  if (isLoading || !data) {
    return <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5 text-sm text-muted-foreground">Carregando…</div>
  }

  const permitido = data.permitido
  const id = selecionadoId ?? data.ativoId
  const novo = id === NOVO
  const salvo = novo ? null : (data.temas.find((t) => t.id === id) ?? data.temas[0])
  const padrao = !!salvo?.padrao
  const base: Rascunho = salvo
    ? { nome: salvo.nome, tema: salvo.tema, cor: salvo.corDestaque ?? COR_PADRAO }
    : { nome: proximoNome(data.temas), tema: data.tema, cor: data.corDestaque ?? COR_PADRAO }
  const atual = rascunho ?? base
  // Alterações que se perdem ao trocar de tema ou sair da página.
  const alterado = rascunho !== null && (novo || atual.nome.trim() !== base.nome || atual.tema !== base.tema || atual.cor !== base.cor)
  const podeSalvar = !padrao && permitido && (novo || alterado) && atual.nome.trim() !== ''
  const noSite = !novo && salvo?.id === data.ativoId
  const diferenteDoSite = !novo && (!noSite || base.tema !== data.tema || base.cor !== (data.corDestaque ?? COR_PADRAO))
  const podeAplicar = !novo && !alterado && diferenteDoSite && (padrao || permitido)
  const ocupado = criar.isPending || salvarTema.isPending || aplicar.isPending || excluir.isPending
  const nomeDaBarbearia = barbearia?.nome?.trim() || 'Sua barbearia'
  const modos: ModoTema[] = atual.tema === 'automatico' ? ['escuro', 'claro'] : [atual.tema]
  const ajustada = modos.some((m) => paletaDoSite(m, atual.cor).ajustada)
  const hexDigitado = hex ?? atual.cor
  const cabeMais = data.temas.length < data.limite

  function set(patch: Partial<Rascunho>) {
    setRascunho({ ...atual, ...patch })
  }

  function trocar(proximo: string | null) {
    setSelecionadoId(proximo)
    setRascunho(null)
    setHex(null)
    setTrocaPendente(null)
  }

  function selecionar(proximo: string) {
    if (proximo === id) return
    if (alterado) setTrocaPendente(proximo)
    else trocar(proximo)
  }

  function onSalvar() {
    const dados = { nome: atual.nome.trim(), tema: atual.tema, corDestaque: atual.cor === COR_PADRAO ? null : atual.cor }
    if (novo) {
      criar.mutate(dados, {
        onSuccess: (r) => {
          toast.success('Tema salvo. Use "Aplicar no site" quando quiser colocá-lo no ar.')
          trocar(r.criadoId)
        },
      })
      return
    }
    salvarTema.mutate(
      { id, ...dados },
      {
        onSuccess: () => {
          toast.success(noSite ? 'Tema salvo. Aplique no site para publicar as mudanças.' : 'Tema salvo.')
          setRascunho(null)
          setHex(null)
        },
      },
    )
  }

  function onAplicar() {
    aplicar.mutate(id, {
      onSuccess: () => toast.success(padrao ? 'O site voltou ao visual padrão.' : `"${base.nome}" agora está no site.`),
    })
  }

  function onExcluir() {
    excluir.mutate(id, {
      onSuccess: () => {
        toast.success('Tema excluído.')
        setConfirmandoExclusao(false)
        trocar(null)
      },
    })
  }

  const situacao = novo
    ? 'Salve o tema para poder aplicá-lo no site.'
    : alterado
      ? 'Há alterações não salvas. Salve o tema antes de aplicar no site.'
      : noSite && !diferenteDoSite
        ? 'Este tema está no site.'
        : noSite
          ? 'O site ainda mostra a versão anterior deste tema. Aplique para publicar o que você salvou.'
          : 'Este tema está salvo, mas não está no site.'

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

      <section className="rounded-xl border border-border bg-surface-2 p-4.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[14px] font-bold">Temas</h2>
          <span className="text-[12px] text-muted-foreground">
            {data.temas.length + (novo ? 1 : 0)} de {data.limite}
          </span>
        </div>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Salve até {data.limite} temas e escolha qual aparece no site. Salvar não muda o site: use “Aplicar no site”.
        </p>
        <div role="radiogroup" aria-label="Temas salvos" className="mt-3 grid gap-2 sm:grid-cols-3">
          {data.temas.map((t) => {
            const este = t.id === id
            return (
              <CartaoTema
                key={t.id}
                nome={este ? atual.nome.trim() || t.nome : t.nome}
                tema={este ? atual.tema : t.tema}
                cor={este ? atual.cor : (t.corDestaque ?? COR_PADRAO)}
                selecionado={este}
                noSite={t.id === data.ativoId}
                onClick={() => selecionar(t.id)}
              />
            )
          })}
          {novo && (
            <CartaoTema nome={atual.nome.trim() || 'Novo tema'} tema={atual.tema} cor={atual.cor} selecionado noSite={false} onClick={() => {}} />
          )}
          {permitido && cabeMais && !novo && (
            <button
              type="button"
              onClick={() => selecionar(NOVO)}
              disabled={ocupado}
              className="flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border p-2.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground disabled:opacity-60"
            >
              <Plus className="size-4" aria-hidden />
              Criar tema
            </button>
          )}
        </div>
      </section>

      {padrao && (
        <p className="rounded-xl border border-border bg-surface-2 p-4 text-[12.5px] text-muted-foreground">
          O <b className="text-foreground/90">Tema padrão</b> é o visual original do sistema (escuro com dourado). Ele não pode
          ser editado nem excluído — aplique-o para restaurar a aparência original do site.
        </p>
      )}

      <fieldset disabled={!permitido || padrao || ocupado} className="space-y-4 disabled:opacity-60">
        {!padrao && (
          <section className="rounded-xl border border-border bg-surface-2 p-4.5">
            <Label htmlFor="tema-nome" className="text-[14px] font-bold">
              Nome do tema
            </Label>
            <Input
              id="tema-nome"
              value={atual.nome}
              onChange={(e) => set({ nome: e.target.value })}
              maxLength={40}
              placeholder="Ex.: Verão, Black Friday"
              className="mt-2 max-w-80"
            />
          </section>
        )}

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
            <PreviaDoSite key={m} modo={m} cor={atual.cor} nome={nomeDaBarbearia} />
          ))}
        </div>
      </section>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {!padrao && permitido && (
            <Button onClick={onSalvar} disabled={!podeSalvar || ocupado} aria-busy={criar.isPending || salvarTema.isPending || undefined}>
              {(criar.isPending || salvarTema.isPending) && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Salvar tema
            </Button>
          )}
          {(padrao || permitido) && (
            <Button
              variant={padrao ? 'default' : 'outline'}
              onClick={onAplicar}
              disabled={!podeAplicar || ocupado}
              aria-busy={aplicar.isPending || undefined}
            >
              {aplicar.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Aplicar no site
            </Button>
          )}
          {novo ? (
            <Button variant="ghost" onClick={() => trocar(null)} disabled={ocupado}>
              Cancelar
            </Button>
          ) : (
            !padrao && (
              <Button variant="ghost" className="text-red-soft hover:text-red-soft" onClick={() => setConfirmandoExclusao(true)} disabled={ocupado}>
                Excluir tema
              </Button>
            )
          )}
        </div>
        <p aria-live="polite" className="text-[12px] text-muted-foreground">
          {situacao}
        </p>
      </div>

      <ConfirmDialog
        open={trocaPendente !== null}
        onOpenChange={(aberto) => !aberto && setTrocaPendente(null)}
        title="Descartar as alterações?"
        description={`As mudanças em "${atual.nome.trim() || 'Novo tema'}" ainda não foram salvas e serão perdidas.`}
        confirmLabel="Descartar"
        destructive
        onConfirm={() => trocar(trocaPendente)}
      />
      <ConfirmDialog
        open={confirmandoExclusao}
        onOpenChange={setConfirmandoExclusao}
        title={`Excluir "${base.nome}"?`}
        description={
          noSite
            ? 'Este tema está no site agora: ao excluir, o site volta para o Tema padrão. Essa ação não pode ser desfeita.'
            : 'O tema será excluído da galeria. Essa ação não pode ser desfeita.'
        }
        confirmLabel="Excluir tema"
        destructive
        pending={excluir.isPending}
        closeOnConfirm={false}
        onConfirm={onExcluir}
      />
      <AvisoAlteracoesNaoSalvas
        ativo={alterado}
        mensagem="Você alterou um tema e ainda não salvou. Se sair agora, as alterações serão perdidas."
      />
    </div>
  )
}
