import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Check,
  Eye,
  Lock,
  Monitor,
  Moon,
  MoreVertical,
  Paintbrush,
  Palette,
  Pencil,
  Plus,
  Rocket,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
  useSalvarTemaPadrao,
  type AparenciaConfig,
  type TemaDoSite,
} from './api'
import { BarraDeAcoes, CarregandoConfig, SecaoConfig, SeloConfig } from './ui'

const TEMAS: { id: TemaSite; titulo: string; texto: string; icone: typeof Moon }[] = [
  { id: 'escuro', titulo: 'Escuro', texto: 'Fundo preto, como hoje.', icone: Moon },
  { id: 'claro', titulo: 'Claro', texto: 'Fundo claro, leve e iluminado.', icone: Sun },
  { id: 'automatico', titulo: 'Automático', texto: 'Segue o modo do celular de cada cliente.', icone: Monitor },
]

/** Seleção de um tema ainda não salvo ("Novo tema"). */
const NOVO = 'novo'

type Rascunho = { nome: string; tema: TemaSite; cor: string }
type Formato = 'desktop' | 'celular'

const corDo = (t: Pick<TemaDoSite, 'corDestaque'>) => t.corDestaque ?? COR_PADRAO

/** Miniatura do site da barbearia com o tema e a cor aplicados (só nesta caixa). */
function PreviaDoSite({ modo, cor, nome, formato }: { modo: ModoTema; cor: string; nome: string; formato: Formato }) {
  // Tudo explícito: a prévia não herda o modo nem a cor do painel.
  const vars = paletaCompleta(modo, cor)
  const inicial = (nome.match(/[\p{L}\p{N}]/u)?.[0] ?? 'B').toUpperCase()
  const celular = formato === 'celular'
  return (
    <figure className={cn('min-w-0 flex-1', celular && 'mx-auto w-full max-w-60')}>
      <div
        data-tema={modo}
        style={{ ...(vars as CSSProperties), colorScheme: modo === 'claro' ? 'light' : 'dark' }}
        className={cn(
          'overflow-hidden border border-site-line bg-site-surface text-foreground',
          celular ? 'rounded-[22px] border-[5px] border-surface-3 shadow-lg' : 'rounded-xl',
        )}
      >
        {celular && <div aria-hidden className="mx-auto mt-1.5 h-1.5 w-12 rounded-full bg-site-line" />}
        <div className="flex items-center gap-2 border-b border-site-line px-3 py-2.5">
          <span className="flex size-7 flex-none items-center justify-center rounded-full border-[1.5px] border-gold bg-surface-1 font-display text-[13px] text-gold">
            {inicial}
          </span>
          <span className="truncate font-display text-[13px] tracking-wide text-ink uppercase">{nome}</span>
          {!celular && (
            <span className="ml-auto hidden gap-3 text-[10.5px] text-muted-foreground sm:flex">
              <span>Serviços</span>
              <span>Planos</span>
              <span>Contato</span>
            </span>
          )}
          <span
            className={cn(
              'flex-none rounded-md bg-gold px-2 py-1 text-[10.5px] font-bold text-primary-foreground',
              celular ? 'ml-auto' : 'sm:ml-0 ml-auto',
            )}
          >
            Agendar
          </span>
        </div>
        <div
          className={cn(
            'bg-[repeating-linear-gradient(135deg,var(--hero-a)_0_10px,var(--hero-b)_10px_20px)] p-3',
            celular ? 'space-y-2.5' : 'grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] sm:items-start',
          )}
        >
          <div className="space-y-2.5">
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
    <div className="flex h-14 overflow-hidden rounded-lg border border-border" aria-hidden>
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

/**
 * Cartão da galeria: a área clicável (radio) seleciona o tema para editar; o
 * menu de ações fica ao lado, fora do botão (botão dentro de botão não vale).
 */
function CartaoTema({
  nome,
  tema,
  cor,
  selecionado,
  noSite,
  onClick,
  acoes,
}: {
  nome: string
  tema: TemaSite
  cor: string
  selecionado: boolean
  noSite: boolean
  onClick: () => void
  acoes?: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'relative min-w-0 rounded-xl border transition-colors',
        selecionado ? 'border-gold bg-gold/8' : 'border-border hover:border-gold/50',
      )}
    >
      <button
        type="button"
        role="radio"
        aria-checked={selecionado}
        onClick={onClick}
        className="flex w-full min-w-0 flex-col gap-2 rounded-xl p-2.5 text-left"
      >
        <Miniatura tema={tema} cor={cor} />
        <span className="flex min-w-0 items-center gap-1.5 pr-8">
          <span className="truncate text-[13px] font-semibold">{nome}</span>
          {noSite && <span className="flex-none rounded-full bg-gold/15 px-2 py-0.5 text-[10.5px] font-bold text-ink-gold">No site</span>}
        </span>
        <span className="text-[11.5px] text-muted-foreground">{TEMAS.find((t) => t.id === tema)?.titulo}</span>
      </button>
      {acoes && <div className="absolute right-1.5 bottom-1.5">{acoes}</div>}
    </div>
  )
}

/** "Tema 1", "Tema 2"… (contando só os personalizados) sem repetir um nome já salvo. */
function proximoNome(temas: AparenciaConfig['temas']): string {
  const usados = new Set(temas.map((t) => t.nome.toLowerCase()))
  for (let n = temas.filter((t) => !t.padrao).length + 1; ; n++) if (!usados.has(`tema ${n}`)) return `Tema ${n}`
}

/**
 * Galeria de temas do site: os temas padrão (o visual original, fixo, no
 * escuro e no claro — valem em qualquer plano) e até 2 temas personalizados
 * (recurso do Pro). Salvar um tema não muda o site — só "Aplicar no site" o
 * coloca no ar, e o anterior continua salvo. A cor é livre: os tons são
 * ajustados sozinhos para nada ficar ilegível, e a prévia mostra o resultado.
 * O painel acompanha só a cor do tema que está no site.
 */
export function AparenciaTab() {
  const { data, isLoading, isError, error, refetch } = useAparencia()
  const { data: barbearia } = useBarbearia()
  const criar = useCriarTema()
  const salvarTema = useSalvarTema()
  const salvarPadrao = useSalvarTemaPadrao()
  const aplicar = useAplicarTema()
  const excluir = useExcluirTema()
  // null = acompanha o tema que está no site.
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null)
  const [rascunho, setRascunho] = useState<Rascunho | null>(null)
  const [hex, setHex] = useState<string | null>(null)
  const [trocaPendente, setTrocaPendente] = useState<string | null>(null)
  const [excluirId, setExcluirId] = useState<string | null>(null)
  const [formato, setFormato] = useState<Formato>('desktop')

  if (isError) return <QueryError error={error} onRetry={() => refetch()} />
  if (isLoading || !data) return <CarregandoConfig />

  const permitido = data.permitido
  const id = selecionadoId ?? data.ativoId
  const novo = id === NOVO
  const salvo = novo ? null : (data.temas.find((t) => t.id === id) ?? data.temas[0])
  const padrao = !!salvo?.padrao
  const base: Rascunho = salvo
    ? { nome: salvo.nome, tema: salvo.tema, cor: corDo(salvo) }
    : { nome: proximoNome(data.temas), tema: data.tema, cor: data.corDestaque ?? COR_PADRAO }
  const atual = rascunho ?? base
  // Alterações que se perdem ao trocar de tema ou sair da página (um tema novo ainda não salvo conta).
  const alterado = novo || (rascunho !== null && (atual.nome.trim() !== base.nome || atual.tema !== base.tema || atual.cor !== base.cor))
  // O Tema padrão só muda o modo (em qualquer plano); os personalizados são do Pro.
  const podeSalvar = alterado && (padrao || (permitido && atual.nome.trim() !== ''))
  const podeEditar = padrao || permitido
  const noSite = !novo && salvo?.id === data.ativoId
  const diferenteDoSiteT = (t: TemaDoSite) => t.id !== data.ativoId || t.tema !== data.tema || corDo(t) !== (data.corDestaque ?? COR_PADRAO)
  const diferenteDoSite = !!salvo && diferenteDoSiteT(salvo)
  const podeAplicar = !novo && !alterado && diferenteDoSite && (padrao || permitido)
  const salvando = criar.isPending || salvarTema.isPending || salvarPadrao.isPending
  const ocupado = salvando || aplicar.isPending || excluir.isPending
  const nomeDaBarbearia = barbearia?.nome?.trim() || 'Sua barbearia'
  const modos: ModoTema[] = atual.tema === 'automatico' ? ['escuro', 'claro'] : [atual.tema]
  const ajustada = modos.some((m) => paletaDoSite(m, atual.cor).ajustada)
  const hexDigitado = hex ?? atual.cor
  const cabeMais = data.temas.length < data.limite
  // O limite conta os temas padrão; o selo mostra só os personalizados.
  const fixos = data.temas.filter((t) => t.padrao).length
  const personalizados = data.temas.length - fixos + (novo ? 1 : 0)
  const paraExcluir = excluirId ? data.temas.find((t) => t.id === excluirId) : null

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
    if (!podeSalvar || ocupado) return
    if (padrao) {
      salvarPadrao.mutate(atual.tema, {
        onSuccess: () => {
          toast.success(noSite ? 'Tema padrão salvo. Aplique no site para publicar a mudança.' : 'Tema padrão salvo.')
          setRascunho(null)
        },
      })
      return
    }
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

  function aplicarTema(t: TemaDoSite) {
    aplicar.mutate(t.id, {
      onSuccess: () => toast.success(`"${t.nome}" agora está no site.`),
    })
  }

  function onExcluir() {
    if (!excluirId) return
    excluir.mutate(excluirId, {
      onSuccess: () => {
        toast.success('Tema excluído.')
        if (excluirId === id) trocar(null)
        setExcluirId(null)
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
          : padrao
            ? 'O Tema padrão não está no site. Use “Aplicar no site” para usá-lo.'
            : 'Este tema está salvo, mas não está no site.'

  return (
    <div className="space-y-4">
      {!permitido && (
        <div role="status" className="flex flex-wrap items-start gap-3 rounded-xl border border-gold/40 bg-gold/5 p-4">
          <Lock className="mt-0.5 size-4.5 flex-none text-gold" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold text-ink">Disponível no plano Pro</div>
            <p className="mt-0.5 text-[13px] text-foreground/80">
              Crie temas com a cor dos detalhes que combina com a sua barbearia. No seu plano, o site usa o Tema padrão — no escuro, no
              claro ou no automático.
            </p>
          </div>
          <Button asChild size="sm">
            <Link to="/admin/faturas">Ver planos</Link>
          </Button>
        </div>
      )}

      <SecaoConfig
        id="aparencia-temas"
        icone={Palette}
        titulo="Temas"
        selo={
          <SeloConfig>
            {personalizados} de {data.limite - fixos} personalizados
          </SeloConfig>
        }
        descricao={`Use o Tema padrão (escuro, claro ou automático) ou crie até ${data.limite - fixos} temas seus. Salvar não muda o site: use “Aplicar no site”.`}
        acao={
          permitido &&
          cabeMais &&
          !novo && (
            <Button type="button" size="sm" onClick={() => selecionar(NOVO)} disabled={ocupado}>
              <Plus className="size-3.5" aria-hidden /> Novo tema
            </Button>
          )
        }
      >
        <div role="radiogroup" aria-label="Temas salvos" className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {data.temas.map((t) => {
            const este = t.id === id
            const podeAplicarEste = diferenteDoSiteT(t) && (t.padrao || permitido) && !(este && alterado)
            return (
              <CartaoTema
                key={t.id}
                nome={este ? atual.nome.trim() || t.nome : t.nome}
                tema={este ? atual.tema : t.tema}
                cor={este ? atual.cor : corDo(t)}
                selecionado={este}
                noSite={t.id === data.ativoId}
                onClick={() => selecionar(t.id)}
                acoes={
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" size="icon-sm" variant="ghost" aria-label={`Ações do tema ${t.nome}`} disabled={ocupado}>
                        <MoreVertical className="size-4" aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onSelect={() => selecionar(t.id)} disabled={este}>
                        <Pencil className="size-3.5" aria-hidden /> Editar
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => aplicarTema(t)} disabled={!podeAplicarEste}>
                        <Rocket className="size-3.5" aria-hidden /> Aplicar no site
                      </DropdownMenuItem>
                      {!t.padrao && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => setExcluirId(t.id)} className="text-red-soft focus:text-red-soft">
                            <Trash2 className="size-3.5" aria-hidden /> Excluir
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                }
              />
            )
          })}
          {novo && (
            <CartaoTema
              nome={atual.nome.trim() || 'Novo tema'}
              tema={atual.tema}
              cor={atual.cor}
              selecionado
              noSite={false}
              onClick={() => {}}
            />
          )}
          {permitido && cabeMais && !novo && (
            <button
              type="button"
              onClick={() => selecionar(NOVO)}
              disabled={ocupado}
              aria-label="Criar tema"
              className="flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border p-2.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground disabled:opacity-60"
            >
              <Plus className="size-4" aria-hidden />
              Criar tema
            </button>
          )}
        </div>
      </SecaoConfig>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] xl:items-start">
        <SecaoConfig
          id="aparencia-editar"
          icone={Paintbrush}
          titulo={novo ? 'Novo tema' : padrao && salvo ? salvo.nome : 'Editar tema'}
          descricao={padrao ? 'O visual original do site: escolha o fundo.' : 'Nome, fundo e cor dos detalhes do tema selecionado.'}
        >
          {padrao && (
            <p className="mb-4 rounded-xl border border-border bg-surface-1/60 p-3.5 text-[12.5px] text-muted-foreground">
              O <b className="text-foreground/90">Tema padrão</b> é o visual original do sistema, com o dourado. Escolha se o site fica
              escuro, claro ou acompanha o modo do celular de cada cliente — o resto do visual é o mesmo, e no claro o dourado ganha um tom
              mais fechado para continuar legível. O nome e a cor não mudam, ele vale em qualquer plano e não pode ser excluído.
            </p>
          )}
          <fieldset disabled={!podeEditar || ocupado} className="space-y-5 disabled:opacity-60">
            {!padrao && (
              <div>
                <Label htmlFor="tema-nome" className="text-[13px] font-semibold text-ink">
                  Nome do tema
                </Label>
                <Input
                  id="tema-nome"
                  value={atual.nome}
                  onChange={(e) => set({ nome: e.target.value })}
                  maxLength={40}
                  placeholder="Ex.: Verão, Black Friday"
                  className="mt-1.5 sm:max-w-80"
                />
              </div>
            )}

            <div>
              <div className="text-[13px] font-semibold text-ink">Tema do site</div>
              <div role="radiogroup" aria-label="Tema do site" className="mt-2 grid gap-2 sm:grid-cols-3">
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
            </div>

            {padrao ? (
              <div>
                <div className="text-[13px] font-semibold text-ink">Cor dos detalhes</div>
                <p className="mt-1 flex items-center gap-2 text-[12px] text-muted-foreground">
                  <span aria-hidden className="size-5 flex-none rounded-full border border-border" style={{ background: COR_PADRAO }} />
                  Dourado original — no Tema padrão a cor é fixa. Para outra cor, crie um tema seu.
                </p>
              </div>
            ) : (
              <div>
                <div className="text-[13px] font-semibold text-ink">Cor dos detalhes</div>
                <p className="mt-0.5 text-[12px] text-muted-foreground">Botões, dia selecionado, estrelas e destaques do site.</p>
                <div role="radiogroup" aria-label="Cores sugeridas" className="mt-2.5 flex flex-wrap gap-2">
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
                        className={cn(
                          'flex size-9 items-center justify-center rounded-full border-2',
                          on ? 'border-foreground' : 'border-transparent',
                        )}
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
              </div>
            )}
          </fieldset>
        </SecaoConfig>

        <SecaoConfig
          id="aparencia-previa"
          icone={Eye}
          titulo="Prévia do site"
          descricao="Como o cliente vai ver o site com este tema."
          className="xl:sticky xl:top-20"
          acao={
            <div role="group" aria-label="Formato da prévia" className="flex rounded-lg border border-border bg-surface-1 p-0.5">
              {(
                [
                  { valor: 'desktop', rotulo: 'Desktop', icone: Monitor },
                  { valor: 'celular', rotulo: 'Celular', icone: Smartphone },
                ] as const
              ).map((o) => (
                <button
                  key={o.valor}
                  type="button"
                  aria-pressed={formato === o.valor}
                  onClick={() => setFormato(o.valor)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-semibold transition-colors',
                    formato === o.valor ? 'bg-gold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <o.icone className="size-3.5" aria-hidden /> {o.rotulo}
                </button>
              ))}
            </div>
          }
        >
          <section
            aria-label="Prévia"
            className={cn('flex gap-3', formato === 'celular' ? 'flex-row flex-wrap justify-center' : 'flex-col')}
          >
            {modos.map((m) => (
              <PreviaDoSite key={m} modo={m} cor={atual.cor} nome={nomeDaBarbearia} formato={formato} />
            ))}
          </section>
        </SecaoConfig>
      </div>

      <BarraDeAcoes
        alterado={alterado}
        salvando={salvando}
        onSalvar={podeEditar ? onSalvar : undefined}
        onCancelar={
          novo
            ? () => trocar(null)
            : podeEditar
              ? () => {
                  setRascunho(null)
                  setHex(null)
                }
              : undefined
        }
        podeSalvar={podeSalvar && !ocupado}
        rotuloSalvar="Salvar tema"
        situacao={situacao}
        acoesFinais={
          (padrao || permitido) && (
            <Button
              type="button"
              variant={padrao ? 'default' : 'outline'}
              onClick={() => salvo && aplicarTema(salvo)}
              disabled={!podeAplicar || ocupado}
              aria-busy={aplicar.isPending || undefined}
            >
              <Rocket className="size-4" aria-hidden />
              {aplicar.isPending ? 'Aplicando…' : 'Aplicar no site'}
            </Button>
          )
        }
      >
        {!novo && !padrao && salvo && (
          <Button
            type="button"
            variant="ghost"
            className="text-red-soft hover:text-red-soft"
            onClick={() => setExcluirId(salvo.id)}
            disabled={ocupado}
          >
            <Trash2 className="size-4" aria-hidden /> Excluir tema
          </Button>
        )}
      </BarraDeAcoes>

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
        open={!!paraExcluir}
        onOpenChange={(aberto) => !aberto && setExcluirId(null)}
        title={`Excluir "${paraExcluir?.nome ?? ''}"?`}
        description={
          paraExcluir?.id === data.ativoId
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
