import { useState, type ReactNode } from 'react'
import { Lock } from 'lucide-react'
import type { UseQueryResult } from '@tanstack/react-query'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'
import { ProvedorDeExportacao, type Csv } from './exportar'

export interface AbaDeRelatorio<Id extends string> {
  id: Id
  nome: string
  /** A pergunta que a aba responde (aparece abaixo das subabas). */
  pergunta: string
}

function abaLembrada<Id extends string>(chave: string, abas: AbaDeRelatorio<Id>[]): Id {
  try {
    const salva = localStorage.getItem(chave)
    return abas.some((a) => a.id === salva) ? (salva as Id) : abas[0].id
  } catch {
    return abas[0].id
  }
}

/**
 * Subabas de um grupo de Relatórios (Faturamento, Clientes…): navegação, a aba
 * lembrada no navegador, o aviso de plano e a exportação. Só a aba aberta é
 * desenhada (e buscada).
 */
export function GrupoDeRelatorios<Id extends string>({
  rotulo,
  chave,
  abas,
  bloqueio,
  onCsv,
  inicial,
  children,
}: {
  /** Nome acessível da navegação, ex.: "Relatórios de clientes". */
  rotulo: string
  /** Chave do localStorage que lembra a subaba aberta. */
  chave: string
  abas: AbaDeRelatorio<Id>[]
  /** Fora do plano: o que o grupo entrega, no lugar dos dados. */
  bloqueio?: { titulo: string; texto: string } | null
  /** O "Exportar CSV" do topo baixa o que a aba aberta informar aqui. */
  onCsv: (csv: Csv | null) => void
  /** Aba pedida por um link (ex.: Despesas › "Ver o lucro do mês"); vale mais que a lembrada. */
  inicial?: string | null
  children: (aba: Id, irPara: (id: Id) => void) => ReactNode
}) {
  const [aba, setAba] = useState<Id>(() => (abas.some((a) => a.id === inicial) ? (inicial as Id) : abaLembrada(chave, abas)))
  const atual = abas.find((a) => a.id === aba) ?? abas[0]

  function irPara(id: Id) {
    setAba(id)
    try {
      localStorage.setItem(chave, id)
    } catch {
      // Sem armazenamento: só não lembra a aba na próxima visita.
    }
  }

  if (bloqueio) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-gold/30 bg-gold-soft px-6 py-12 text-center">
        <span className="flex size-12 items-center justify-center rounded-full border border-gold/40 text-gold">
          <Lock className="size-5" />
        </span>
        <div className="font-display text-lg text-ink">{bloqueio.titulo}</div>
        <p className="max-w-lg text-[13px] leading-relaxed text-muted-foreground">{bloqueio.texto}</p>
        <p className="text-[12px] text-ink-gold">Disponível nos planos com relatórios avançados — altere o plano da barbearia para liberar.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3.5">
      <nav aria-label={rotulo} className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max gap-1.5 pb-0.5 sm:w-auto sm:flex-wrap">
          {abas.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-current={a.id === aba ? 'page' : undefined}
              onClick={() => irPara(a.id)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-[12.5px] whitespace-nowrap transition-colors',
                a.id === aba ? 'border-gold bg-gold/10 font-semibold text-ink-gold' : 'border-border bg-surface-1 text-muted-foreground hover:border-gold/50 hover:text-foreground',
              )}
            >
              {a.nome}
            </button>
          ))}
        </div>
      </nav>
      <p className="-mt-1 text-[12.5px] text-muted-foreground">{atual.pergunta}</p>

      <ProvedorDeExportacao value={onCsv}>{children(aba, irPara)}</ProvedorDeExportacao>
    </div>
  )
}

/** Mostra a aba quando os dados chegam; enquanto isso, o esqueleto; se falhar, o erro com "tentar de novo". */
export function ComDados<T>({ consulta, children }: { consulta: UseQueryResult<T>; children: (dados: T) => ReactNode }) {
  if (consulta.isError) return <QueryError error={consulta.error} onRetry={() => consulta.refetch()} />
  if (consulta.isLoading || consulta.data === undefined) return <Carregando />
  return <>{children(consulta.data)}</>
}

export function Carregando() {
  return (
    <div aria-busy className="flex flex-col gap-3.5" aria-label="Carregando relatório">
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-[78px] animate-pulse rounded-xl border border-border bg-surface-2" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-xl border border-border bg-surface-2" />
    </div>
  )
}
