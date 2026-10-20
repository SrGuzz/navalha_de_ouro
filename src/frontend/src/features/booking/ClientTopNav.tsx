import { useEffect, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { initials } from '@/lib/format'
import { ConteudoDoAvatar } from '@/components/shared/FotoAvatar'
import { useAuthStore } from '@/store/auth-store'
import { usePwa } from '@/pwa/context'
import { useBookingStore } from './store'
import { useEmPreparacao } from './useEmPreparacao'

const LINKS = [
  { to: '/', label: 'Início', exato: true, logado: false },
  { to: '/servicos', label: 'Serviços', exato: false, logado: false },
  { to: '/planos', label: 'Planos', exato: false, logado: false },
  { to: '/agendamentos', label: 'Agendamentos', exato: false, logado: true },
]

/** A página já rolou além de `limite` px? (atualiza só quando cruza o limite) */
function useRolouAlem(limite: number, ativo: boolean) {
  const [passou, setPassou] = useState(false)
  useEffect(() => {
    if (!ativo) return
    const medir = () => setPassou(window.scrollY > limite)
    medir()
    window.addEventListener('scroll', medir, { passive: true })
    return () => window.removeEventListener('scroll', medir)
  }, [limite, ativo])
  return ativo ? passou : true
}

/**
 * Navegação da área do cliente no tablet/desktop (a partir de 768px). No
 * celular quem navega é a barra inferior (ClientTabBar).
 */
export function ClientTopNav() {
  const navigate = useNavigate()
  const cliente = useAuthStore((s) => s.cliente)
  const reset = useBookingStore((s) => s.reset)
  // Em preparação só o Início existe: sem menu, agendamento nem conta.
  const { emPreparacao } = useEmPreparacao()
  // Nome da barbearia vem do contexto da PWA (já buscado para o título da aba).
  const { nomeApp } = usePwa()
  const nome = nomeApp?.trim() ?? ''
  const inicial = (nome.match(/[\p{L}\p{N}]/u)?.[0] ?? '').toUpperCase()
  // Na página inicial o banner já apresenta a barbearia: o nome no topo só
  // aparece depois que o banner sai da tela (evita a marca repetida).
  const naHome = useLocation().pathname === '/'
  const mostrarNome = useRolouAlem(260, naHome)

  function agendar() {
    reset()
    navigate('/agendar')
  }

  return (
    <header className="sticky top-0 z-50 hidden border-b border-site-line bg-site-surface/95 backdrop-blur md:block">
      <div className="mx-auto flex h-16 max-w-[1180px] items-center gap-3 px-6 lg:gap-6">
        <NavLink to="/" className="flex min-w-0 items-center gap-2.5" aria-label={nome ? `${nome} — início` : 'Início'}>
          <span
            aria-hidden
            className="flex size-9 flex-none items-center justify-center rounded-full border-[1.5px] border-gold bg-surface-1 font-display text-base text-gold"
          >
            {inicial}
          </span>
          {nome ? (
            <span
              aria-hidden={!mostrarNome}
              className={cn(
                'hidden max-w-[300px] truncate font-display text-[15px] tracking-wide text-ink uppercase transition-all duration-300 lg:block',
                mostrarNome ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-1 opacity-0',
              )}
            >
              {nome}
            </span>
          ) : (
            <span className="hidden h-4 w-36 animate-pulse rounded bg-highlight lg:block" aria-hidden />
          )}
        </NavLink>

        <nav aria-label="Navegação principal" className="flex items-center gap-1">
          {LINKS.filter((l) => (emPreparacao ? l.to === '/' : !l.logado || cliente)).map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.exato}
              className={({ isActive }) =>
                cn(
                  'rounded-lg px-2.5 py-2 text-[13.5px] font-medium whitespace-nowrap transition-colors lg:px-3',
                  isActive ? 'text-gold' : 'text-muted-foreground hover:text-foreground',
                )
              }
            >
              {l.label}
            </NavLink>
          ))}
        </nav>

        {!emPreparacao && (
          <div className="ml-auto flex items-center gap-2.5">
            <button
              onClick={agendar}
              className="rounded-lg bg-gold px-4 py-2 text-[13.5px] font-bold whitespace-nowrap text-primary-foreground hover:bg-gold-hover"
            >
              Agendar horário
            </button>
            {cliente ? (
              <NavLink
                to="/conta"
                aria-label="Minha conta"
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-full border p-1 text-[13px] font-semibold whitespace-nowrap transition-colors lg:pr-3',
                    isActive ? 'border-gold text-gold' : 'border-border text-foreground/85 hover:border-gold',
                  )
                }
              >
                <span className="flex size-7 items-center justify-center overflow-hidden rounded-full border-[1.5px] border-gold bg-surface-1 text-[10.5px] font-bold text-gold">
                  <ConteudoDoAvatar fotoUrl={cliente.fotoUrl}>{initials(cliente.nome)}</ConteudoDoAvatar>
                </span>
                <span className="hidden lg:inline">Minha conta</span>
              </NavLink>
            ) : (
              <NavLink
                to="/login"
                className="rounded-lg border border-border px-3.5 py-2 text-[13.5px] font-semibold whitespace-nowrap text-foreground/85 hover:border-gold hover:text-gold"
              >
                Entrar
              </NavLink>
            )}
          </div>
        )}
      </div>
    </header>
  )
}
