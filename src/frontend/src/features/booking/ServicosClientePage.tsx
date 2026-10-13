import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Scissors, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/shared/EmptyState'
import { QueryError } from '@/components/shared/QueryError'
import { useAuthStore } from '@/store/auth-store'
import { ServicoItem } from './ServicoItem'
import { useServicosDaVitrine } from './useServicosDaVitrine'
import { useBarbearia } from '@/features/configuracoes/api'
import { tituloDosServicos, useTituloDaPagina } from '@/lib/seo'

/** A partir de quantos serviços a busca aparece. */
const BUSCA_A_PARTIR_DE = 7

/** Sem acento e minúsculo, para "sobrancelha" achar "Sobrancelha" e "degrade" achar "Degradê". */
function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/**
 * Todos os serviços da barbearia (pública), dos mais agendados para os menos.
 * Tocar num serviço abre o agendamento com ele já escolhido.
 */
export function ServicosClientePage() {
  const navigate = useNavigate()
  const cliente = useAuthStore((s) => s.cliente)
  const { servicos, isLoading, error, refetch, escolher } = useServicosDaVitrine()
  const { data: barbearia } = useBarbearia()
  useTituloDaPagina(barbearia?.nome?.trim() ? tituloDosServicos(barbearia.nome.trim()) : null)
  const [busca, setBusca] = useState('')

  const termo = normalizar(busca.trim())
  const filtrados = termo ? servicos.filter((s) => normalizar(s.nome).includes(termo)) : servicos

  return (
    <div className={cn('p-5 pb-10 md:px-6 md:pt-8 md:pb-12', cliente && 'pb-24')}>
      <div className="mb-5 flex items-center gap-3">
        <button
          onClick={() => navigate('/')}
          aria-label="Voltar ao início"
          className="flex size-8.5 items-center justify-center rounded-lg border border-border text-foreground/80"
        >
          ←
        </button>
        <div>
          <h1 className="font-display text-[17px] text-ink">Serviços</h1>
          <p className="text-xs text-muted-foreground">Toque em um serviço para agendar.</p>
        </div>
      </div>

      {servicos.length >= BUSCA_A_PARTIR_DE && (
        <div className="relative mb-4">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-2" />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar serviço"
            aria-label="Buscar serviço"
            className="w-full rounded-xl border border-border bg-surface-2 py-2.5 pr-3 pl-9 text-sm outline-none focus:border-gold"
          />
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-gold" /> Carregando serviços…
        </div>
      ) : error ? (
        <QueryError error={error} onRetry={() => refetch()} />
      ) : servicos.length === 0 ? (
        <EmptyState icon={Scissors} title="Nenhum serviço disponível" description="Esta barbearia ainda não cadastrou serviços." />
      ) : filtrados.length === 0 ? (
        <div className="py-10 text-center text-[12.5px] text-muted-foreground">Nenhum serviço encontrado para “{busca.trim()}”.</div>
      ) : (
        <div className="flex flex-col gap-2 md:grid md:grid-cols-2 xl:grid-cols-3">
          {filtrados.map((s) => (
            <ServicoItem key={s.id} servico={s} onEscolher={escolher} />
          ))}
        </div>
      )}
    </div>
  )
}
