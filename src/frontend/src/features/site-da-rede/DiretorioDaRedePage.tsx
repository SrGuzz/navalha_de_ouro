import type { ReactNode } from 'react'
import { ArrowUpRight, Clock, MapPin, Store } from 'lucide-react'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/shared/EmptyState'
import { QueryError } from '@/components/shared/QueryError'
import { useTituloDaPagina } from '@/lib/seo'
import { redeIndisponivel, useDiretorioDaRede, type UnidadeDoDiretorio } from './api'
import { TITULO_REDE_INDISPONIVEL, tituloDoDiretorio, tituloNaoEncontrada } from './textos'

function Moldura({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-16">{children}</main>
    </div>
  )
}

function CartaoDaUnidade({ unidade }: { unidade: UnidadeDoDiretorio }) {
  const disponivel = unidade.situacao === 'disponivel' && unidade.url
  return (
    <li className="flex flex-col rounded-2xl border border-border bg-surface-1 p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 font-display text-lg break-words text-ink">{unidade.nome}</h2>
        {!disponivel && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground">
            <Clock className="size-3" aria-hidden />
            Em breve
          </span>
        )}
      </div>
      {unidade.endereco && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground">
          <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{unidade.endereco}</span>
        </p>
      )}
      <div className="mt-auto pt-5">
        {disponivel ? (
          // Endereço montado pelo servidor; nada de sessão, código ou parâmetro anexado.
          <a
            href={unidade.url!}
            rel="noopener"
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:w-auto"
          >
            Ver unidade
            <ArrowUpRight className="size-4" aria-hidden />
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">Esta unidade está se preparando para abrir.</p>
        )}
      </div>
    </li>
  )
}

function Carregando() {
  return (
    <div aria-busy="true" aria-label="Carregando unidades">
      <div className="h-9 w-2/3 max-w-sm animate-pulse rounded-lg bg-surface-1" />
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <li key={i} className="h-40 animate-pulse rounded-2xl border border-border bg-surface-1" />
        ))}
      </ul>
    </div>
  )
}

/**
 * Página-diretório do endereço de uma rede: o nome da organização e as unidades,
 * cada uma levando ao próprio site (login, agenda e conta continuam lá).
 */
export function DiretorioDaRedePage() {
  const { data, error, isPending, isError, refetch, isFetching } = useDiretorioDaRede()
  useTituloDaPagina(data ? tituloDoDiretorio(data.rede.nome) : redeIndisponivel(error) ? TITULO_REDE_INDISPONIVEL : null)

  if (isPending) {
    return (
      <Moldura>
        <Carregando />
      </Moldura>
    )
  }

  if (isError) {
    return (
      <Moldura>
        {redeIndisponivel(error) ? (
          <EmptyState icon={Store} title={TITULO_REDE_INDISPONIVEL} description="Este endereço não tem uma rede de barbearias ativa no momento." />
        ) : (
          <QueryError error={error} onRetry={isFetching ? undefined : () => void refetch()} />
        )}
      </Moldura>
    )
  }

  const { rede, unidades } = data
  return (
    <Moldura>
      <header>
        <p className="text-sm text-muted-foreground">Rede de barbearias</p>
        <h1 className="mt-1 font-display text-3xl break-words text-ink sm:text-4xl">{rede.nome}</h1>
        <p className="mt-3 text-muted-foreground">Escolha a unidade para ver serviços, horários e agendar.</p>
      </header>
      {unidades.length === 0 ? (
        <div className="mt-8">
          <EmptyState icon={Store} title="Nenhuma unidade disponível" description="As unidades desta rede aparecem aqui assim que abrirem." />
        </div>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Unidades">
          {unidades.map((u) => (
            <CartaoDaUnidade key={u.id} unidade={u} />
          ))}
        </ul>
      )}
    </Moldura>
  )
}

/** Qualquer outro caminho no endereço da rede: não há agendamento, login nem painel aqui. */
export function PaginaNaoEncontradaDaRede() {
  // Mesmo título do servidor quando o nome da rede é conhecido; senão fica o do HTML inicial.
  const { data } = useDiretorioDaRede()
  useTituloDaPagina(data ? tituloNaoEncontrada(data.rede.nome) : null)
  return (
    <Moldura>
      <EmptyState
        icon={Store}
        title="Página não encontrada"
        description="Este endereço mostra só as unidades da rede. Para agendar, entre no site da unidade."
        action={
          <Link to="/" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            Ver unidades
          </Link>
        }
      />
    </Moldura>
  )
}
