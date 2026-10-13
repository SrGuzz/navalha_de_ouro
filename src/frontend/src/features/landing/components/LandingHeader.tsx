import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Menu, X } from 'lucide-react'
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { NAV_LINKS } from '../content'
import { NavalhaLogo } from './Marcas'
import { CtaLink } from './CtaLink'

/**
 * Cabeçalho fixo: transparente sobre o hero e com fundo sutil depois do início
 * do scroll. A troca usa um IntersectionObserver num marcador no topo da página
 * (sem listener de scroll). No celular, o menu abre num painel acessível
 * (foco preso, Esc fecha, foco volta ao botão).
 */
export function LandingHeader({ loginUrl, startUrl }: { loginUrl: string; startUrl: string }) {
  const sentinela = useRef<HTMLDivElement>(null)
  const [rolou, setRolou] = useState(false)
  const [menuAberto, setMenuAberto] = useState(false)
  const destinoPendente = useRef<string | null>(null)

  useEffect(() => {
    const alvo = sentinela.current
    if (!alvo || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setRolou(!entry.isIntersecting))
    observer.observe(alvo)
    return () => observer.disconnect()
  }, [])

  // No menu mobile a página fica travada enquanto o painel está aberto: guarda o
  // destino, fecha e só então rola até a seção.
  function irPeloMenu(event: MouseEvent<HTMLAnchorElement>, href: string) {
    event.preventDefault()
    destinoPendente.current = href.slice(1)
    setMenuAberto(false)
  }

  function aoFecharMenu(event: Event) {
    const id = destinoPendente.current
    destinoPendente.current = null
    if (!id) return
    const secao = document.getElementById(id)
    if (!secao) return
    event.preventDefault()
    window.history.replaceState(null, '', `#${id}`)
    secao.scrollIntoView()
    secao.focus({ preventScroll: true })
  }

  return (
    <>
      <div ref={sentinela} aria-hidden className="pointer-events-none absolute top-0 left-0 h-4 w-px" />
      <header
        className={cn(
          'fixed inset-x-0 top-0 z-50 border-b transition-[background-color,border-color,backdrop-filter] duration-300',
          rolou
            ? 'border-white/[0.07] bg-[#08090b]/80 backdrop-blur-xl'
            : 'border-transparent bg-transparent',
        )}
      >
        <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-6 px-4 sm:px-8">
          <a href="#topo" className="rounded-lg" aria-label="Navalha — início">
            <NavalhaLogo tamanho={28} />
          </a>

          <nav aria-label="Seções" className="ml-4 hidden flex-1 items-center gap-1 lg:flex">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-lg px-3 py-2 text-[13.5px] text-[#a3a5ab] transition-colors hover:text-[#f1eee6]"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="ml-auto hidden items-center gap-2 lg:flex">
            <CtaLink href={loginUrl} variante="fantasma" className="min-h-10 px-3 text-[13.5px]">
              Entrar
            </CtaLink>
            <CtaLink href={startUrl} className="min-h-10 px-4 text-[13.5px]">
              Começar agora
            </CtaLink>
          </div>

          <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="ml-auto flex size-11 items-center justify-center rounded-xl border border-white/[0.1] text-[#e7e5df] lg:hidden"
                aria-label="Abrir menu"
              >
                <Menu className="size-5" aria-hidden />
              </button>
            </SheetTrigger>
            <SheetContent
              side="top"
              showCloseButton={false}
              aria-describedby={undefined}
              onCloseAutoFocus={aoFecharMenu}
              className="lp-root border-white/[0.08] bg-[#0b0c0f]/95 px-4 pt-3 pb-6 text-[#eeece6] backdrop-blur-xl sm:px-8"
            >
              <div className="flex h-12 items-center justify-between">
                <SheetTitle className="sr-only">Menu</SheetTitle>
                <NavalhaLogo tamanho={28} />
                <SheetClose asChild>
                  <button
                    type="button"
                    className="flex size-11 items-center justify-center rounded-xl border border-white/[0.1]"
                    aria-label="Fechar menu"
                  >
                    <X className="size-5" aria-hidden />
                  </button>
                </SheetClose>
              </div>
              <nav aria-label="Seções" className="mt-2 flex flex-col">
                {NAV_LINKS.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={(e) => irPeloMenu(e, link.href)}
                    className="border-b border-white/[0.06] py-3.5 font-display text-[22px] text-[#f1eee6]"
                  >
                    {link.label}
                  </a>
                ))}
              </nav>
              <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                <CtaLink href={startUrl} seta>
                  Começar agora
                </CtaLink>
                <CtaLink href={loginUrl} variante="secundario">
                  Entrar
                </CtaLink>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>
    </>
  )
}
