import { Link } from 'react-router-dom'
import { Scissors } from 'lucide-react'

/**
 * Site público de uma barbearia que ainda não terminou a configuração
 * (serviço, profissional e horário de funcionamento). Nada de vitrine vazia ou
 * de agendamento num lugar que ainda não atende online.
 */
export function EmPreparacao({ nome }: { nome: string }) {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 py-16 text-center">
      <span className="flex size-16 items-center justify-center rounded-full border border-gold/40 bg-gold-soft text-gold">
        <Scissors className="size-7" aria-hidden />
      </span>
      {nome && <div className="mt-6 font-display text-[28px] leading-tight text-ink">{nome}</div>}
      <p className="mt-3 text-[14px] leading-relaxed text-muted-foreground">
        Estamos preparando tudo para você agendar online. Volte em breve.
      </p>
      <p className="mt-10 text-[12.5px] text-muted-foreground">
        É o responsável por esta barbearia?{' '}
        <Link to="/admin/login" className="font-semibold text-gold">
          Entrar no painel
        </Link>
      </p>
    </div>
  )
}
