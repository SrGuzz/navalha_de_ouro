import { Link } from 'react-router-dom'
import { CONTATO_EMAIL, CONTATO_HREF, EMPRESA, NAV_LINKS, PRODUTO } from '../content'
import { AwCodeLogo } from '../components/Marcas'

const LINK = 'text-[14px] text-[#9a9ca3] transition-colors hover:text-[#f1eee6]'

export function LandingFooter({ loginUrl, startUrl }: { loginUrl: string; startUrl: string }) {
  return (
    <footer className="border-t border-white/[0.07] px-4 pt-14 pb-10 sm:px-8">
      <div className="mx-auto grid max-w-[1240px] grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="col-span-2 md:col-span-1">
          <AwCodeLogo />
          <p className="mt-4 max-w-[300px] text-[14px] leading-relaxed text-[#7d8088]">
            {EMPRESA} cria software para negócios de serviço. {PRODUTO} é a nossa plataforma de gestão para barbearias.
          </p>
        </div>
        <nav aria-label="Produto">
          <h2 className="text-[12px] font-semibold tracking-[0.14em] text-[#c9c8c2] uppercase">Produto</h2>
          <ul className="mt-4 space-y-2.5">
            {NAV_LINKS.filter((l) => l.href !== '#contato').map((l) => (
              <li key={l.href}>
                <a href={l.href} className={LINK}>
                  {l.label}
                </a>
              </li>
            ))}
            <li>
              <a href="#perguntas" className={LINK}>
                Perguntas frequentes
              </a>
            </li>
          </ul>
        </nav>
        <nav aria-label="Acesso">
          <h2 className="text-[12px] font-semibold tracking-[0.14em] text-[#c9c8c2] uppercase">Acesso</h2>
          <ul className="mt-4 space-y-2.5">
            <li>
              <a href={startUrl} className={LINK}>
                Cadastrar barbearia
              </a>
            </li>
            <li>
              <a href={loginUrl} className={LINK}>
                Entrar na minha barbearia
              </a>
            </li>
            <li>
              <a href={CONTATO_HREF} className={LINK}>
                Contato
              </a>
            </li>
          </ul>
        </nav>
        <nav aria-label="Legal">
          <h2 className="text-[12px] font-semibold tracking-[0.14em] text-[#c9c8c2] uppercase">Legal</h2>
          <ul className="mt-4 space-y-2.5">
            <li>
              <Link to="/termos-de-uso" className={LINK}>
                Termos
              </Link>
            </li>
            <li>
              <Link to="/politica-de-privacidade" className={LINK}>
                Privacidade
              </Link>
            </li>
            <li>
              <Link to="/exclusao-de-dados" className={LINK}>
                Exclusão de dados
              </Link>
            </li>
          </ul>
        </nav>
      </div>
      <div className="mx-auto mt-12 flex max-w-[1240px] flex-col gap-2 border-t border-white/[0.06] pt-6 text-[12.5px] text-[#6f727a] sm:flex-row sm:justify-between">
        <span>
          © {new Date().getFullYear()} {EMPRESA}. Todos os direitos reservados.
        </span>
        <a href={CONTATO_HREF} className="transition-colors hover:text-[#c9c8c2]">
          {CONTATO_EMAIL}
        </a>
      </div>
    </footer>
  )
}
