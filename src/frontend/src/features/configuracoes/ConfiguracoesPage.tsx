import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { cn } from '@/lib/utils'
import { AparenciaTab } from './AparenciaTab'
import { DadosTab } from './DadosTab'
import { DivulgacaoTab } from './DivulgacaoTab'
import { FidelidadeTab } from './FidelidadeTab'
import { HorariosTab } from './HorariosTab'
import { IntegracoesTab } from './IntegracoesTab'
import { ProtecaoFaltasTab } from './ProtecaoFaltasTab'
import { RegrasAgendamentoTab } from './RegrasAgendamentoTab'
import { UsuariosTab } from './UsuariosTab'
import { ProvedorDeAlteracoes } from './ui'

const TABS = [
  { id: 'dados', label: 'Dados da barbearia', Aba: DadosTab },
  { id: 'horarios', label: 'Horários', Aba: HorariosTab },
  { id: 'divulgacao', label: 'Divulgação', Aba: DivulgacaoTab },
  { id: 'aparencia', label: 'Aparência do site', Aba: AparenciaTab },
  { id: 'regras', label: 'Regras de agendamento', Aba: RegrasAgendamentoTab },
  { id: 'protecao', label: 'Proteção contra faltas', Aba: ProtecaoFaltasTab },
  { id: 'fidelidade', label: 'Fidelidade', Aba: FidelidadeTab },
  { id: 'integracoes', label: 'Integrações', Aba: IntegracoesTab },
  { id: 'usuarios', label: 'Usuários e permissões', Aba: UsuariosTab },
]

/**
 * Configurações da barbearia: cada aba cuida do próprio rascunho, da barra de
 * salvar e do aviso de alterações não salvas.
 */
export function ConfiguracoesPage() {
  // ?aba=divulgacao (ex.: notificação de boas-vindas) abre direto na aba.
  const [tab, setTab] = useState(() => {
    const aba = new URLSearchParams(window.location.search).get('aba')
    return TABS.some((t) => t.id === aba) ? (aba as string) : 'dados'
  })
  const atual = TABS.find((t) => t.id === tab) ?? TABS[0]
  // A barra de ações da aba aberta avisa se há alterações não salvas; trocar
  // de aba descartaria o rascunho, então pede confirmação antes.
  const [alterada, setAlterada] = useState(false)
  const [abaPendente, setAbaPendente] = useState<string | null>(null)

  function irPara(id: string) {
    if (id === tab) return
    if (alterada) setAbaPendente(id)
    else setTab(id)
  }

  // As abas rolam de lado quando não cabem: a borda com mais abas esmaece e
  // ganha uma seta, e a aba escolhida fica sempre à vista. Rola só a barra
  // (scrollIntoView também rolaria a página para baixo). Recalcula quando a
  // barra muda de tamanho: no primeiro desenho a largura ainda não é a final.
  const barra = useRef<HTMLElement>(null)
  const abaAtual = useRef(tab)
  const [sobra, setSobra] = useState({ esquerda: false, direita: false })

  function medirSobra() {
    const nav = barra.current
    if (!nav) return
    const esquerda = nav.scrollLeft > 4
    const direita = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4
    setSobra((s) => (s.esquerda === esquerda && s.direita === direita ? s : { esquerda, direita }))
  }

  /**
   * Rola a barra até a aba escolhida aparecer (fora da área das setas).
   * `doZero`: a menor rolagem que a mostra (ao mudar de tamanho); sem ele, o
   * mínimo de movimento a partir de onde a barra está (ao trocar de aba).
   */
  function mostrarAbaAtual(doZero: boolean) {
    const nav = barra.current
    const botao = document.getElementById(`aba-config-${abaAtual.current}`)
    if (!nav || !botao || nav.clientWidth === 0) return
    const margem = 40
    const esquerda = botao.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft
    const direita = esquerda + botao.offsetWidth
    let alvo = doZero ? 0 : nav.scrollLeft
    if (direita > alvo + nav.clientWidth - margem) alvo = direita - nav.clientWidth + margem
    if (esquerda < alvo + margem) alvo = esquerda - margem
    const left = Math.max(0, alvo)
    if (typeof nav.scrollTo === 'function') nav.scrollTo({ left, behavior: doZero ? 'instant' : 'smooth' })
    else nav.scrollLeft = left
    medirSobra()
  }

  useEffect(() => {
    abaAtual.current = tab
    mostrarAbaAtual(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  useEffect(() => {
    const nav = barra.current
    if (!nav) return
    const aoRolar = () => medirSobra()
    nav.addEventListener('scroll', aoRolar, { passive: true })
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => mostrarAbaAtual(true))
    observador?.observe(nav)
    medirSobra()
    return () => {
      nav.removeEventListener('scroll', aoRolar)
      observador?.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const rolar = (lado: 1 | -1) =>
    barra.current?.scrollBy({
      left: lado * barra.current.clientWidth * 0.6,
      behavior: 'smooth',
    })

  return (
    <div>
      <div className="mb-4.5">
        <h1 className="font-display text-2xl text-ink">Configurações</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">Personalize a barbearia e gerencie tudo em um só lugar.</p>
      </div>

      <div className="relative -mx-4 mb-5 sm:mx-0">
        <nav
          ref={barra}
          aria-label="Seções das configurações"
          className="relative overflow-x-auto px-4 [scrollbar-width:none] sm:px-0 [&::-webkit-scrollbar]:hidden"
        >
          <div className="flex w-max gap-1 rounded-xl border border-border bg-surface-1 p-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                id={`aba-config-${t.id}`}
                type="button"
                aria-current={t.id === tab ? 'page' : undefined}
                onClick={() => irPara(t.id)}
                className={cn(
                  'rounded-lg px-3.5 py-2 text-[12.5px] font-semibold whitespace-nowrap transition-colors',
                  t.id === tab
                    ? 'bg-gold text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-highlight-soft hover:text-foreground',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </nav>
        {sobra.esquerda && (
          <div className="pointer-events-none absolute inset-y-0 left-0 flex w-16 items-center bg-gradient-to-r from-background to-transparent pl-1">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Ver abas anteriores"
              onClick={() => rolar(-1)}
              className="pointer-events-auto hidden size-7 items-center justify-center rounded-full border border-border bg-surface-2 text-muted-foreground shadow-sm hover:text-foreground sm:flex"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
          </div>
        )}
        {sobra.direita && (
          <div className="pointer-events-none absolute inset-y-0 right-0 flex w-16 items-center justify-end bg-gradient-to-l from-background to-transparent pr-1">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Ver mais abas"
              onClick={() => rolar(1)}
              className="pointer-events-auto hidden size-7 items-center justify-center rounded-full border border-border bg-surface-2 text-muted-foreground shadow-sm hover:text-foreground sm:flex"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        )}
      </div>

      <ProvedorDeAlteracoes value={setAlterada}>
        <atual.Aba key={atual.id} />
      </ProvedorDeAlteracoes>

      <ConfirmDialog
        open={abaPendente !== null}
        onOpenChange={(aberto) => !aberto && setAbaPendente(null)}
        title="Sair sem salvar?"
        description={`Você alterou “${atual.label}” e ainda não salvou. Se trocar de aba agora, as alterações serão perdidas.`}
        confirmLabel="Sair sem salvar"
        cancelLabel="Continuar editando"
        onConfirm={() => {
          if (abaPendente) setTab(abaPendente)
          setAbaPendente(null)
        }}
      />
    </div>
  )
}
