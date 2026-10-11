import { useState, type ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'
import { useRelatorioClientes, type RelatorioClientesId, type RelatoriosDeClientes } from './api'
import { ProvedorDeExportacao, type Csv } from './exportar'
import { Assinantes } from './abas/Assinantes'
import { Cadastro } from './abas/Cadastro'
import { ChameDeVolta } from './abas/ChameDeVolta'
import { Faltas } from './abas/Faltas'
import { Fidelidade } from './abas/Fidelidade'
import { ListaEspera } from './abas/ListaEspera'
import { MelhoresClientes } from './abas/MelhoresClientes'
import { Panorama } from './abas/Panorama'
import { Preferencias } from './abas/Preferencias'
import { Retencao } from './abas/Retencao'
import { Satisfacao } from './abas/Satisfacao'
import { Segmentos } from './abas/Segmentos'

const ABAS: { id: RelatorioClientesId; nome: string; pergunta: string }[] = [
  { id: 'panorama', nome: 'Panorama', pergunta: 'A base está crescendo? Quantos estão ativos, novos e sumindo.' },
  { id: 'retencao', nome: 'Retenção', pergunta: 'Quem vem pela primeira vez volta? Em quanto tempo e por quantos meses.' },
  { id: 'chame', nome: 'Chame de volta', pergunta: 'Quem passou do tempo de costume e vale chamar agora.' },
  { id: 'valor', nome: 'Melhores clientes', pergunta: 'Quem mais traz faturamento e quanto vale um cliente no ano.' },
  { id: 'segmentos', nome: 'Segmentos', pergunta: 'Como a base se divide e o que fazer com cada grupo.' },
  { id: 'preferencias', nome: 'Preferências', pergunta: 'Quando os clientes vêm, o que pedem e com quem querem cortar.' },
  { id: 'faltas', nome: 'Faltas e cancelamentos', pergunta: 'Quem falta, cancela em cima da hora ou remarca, e quanto isso custa.' },
  { id: 'assinantes', nome: 'Assinantes', pergunta: 'Os assinantes usam o plano? Quem está perto de cancelar ou atrasado.' },
  { id: 'fidelidade', nome: 'Fidelidade e créditos', pergunta: 'Quem está perto do brinde e quanto há de crédito parado.' },
  { id: 'satisfacao', nome: 'Satisfação', pergunta: 'As notas dos clientes, por profissional, e quem avaliou mal.' },
  { id: 'espera', nome: 'Lista de espera', pergunta: 'Quem quer horário e não encontra, em que dias e com quem.' },
  { id: 'cadastro', nome: 'Cadastro', pergunta: 'Dá para falar com os clientes? Fichas incompletas ou duplicadas.' },
]

const CHAVE_ABA = 'navalha-relatorios-clientes-aba'

function abaLembrada(): RelatorioClientesId {
  try {
    const salva = localStorage.getItem(CHAVE_ABA)
    return ABAS.some((a) => a.id === salva) ? (salva as RelatorioClientesId) : 'panorama'
  } catch {
    return 'panorama'
  }
}

/**
 * Relatórios › Clientes: uma subaba por relatório, calculada no servidor para
 * o período escolhido no topo da página. Só a aba aberta é buscada.
 */
export function RelatoriosClientes({
  de,
  ate,
  bloqueado,
  onCsv,
}: {
  de: string
  ate: string
  bloqueado: boolean
  /** O "Exportar CSV" do topo baixa o que a aba aberta informar aqui. */
  onCsv: (csv: Csv | null) => void
}) {
  const [aba, setAba] = useState<RelatorioClientesId>(abaLembrada)
  const atual = ABAS.find((a) => a.id === aba) ?? ABAS[0]

  function irPara(id: RelatorioClientesId) {
    setAba(id)
    try {
      localStorage.setItem(CHAVE_ABA, id)
    } catch {
      // Sem armazenamento: só não lembra a aba na próxima visita.
    }
  }

  if (bloqueado) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-gold/30 bg-gold-soft px-6 py-12 text-center">
        <span className="flex size-12 items-center justify-center rounded-full border border-gold/40 text-gold">
          <Lock className="size-5" />
        </span>
        <div className="font-display text-lg text-ink">Relatórios de clientes</div>
        <p className="max-w-lg text-[13px] leading-relaxed text-muted-foreground">
          Acompanhe a carteira inteira: quem está ativo, quem voltou, quem passou do tempo de costume (com o WhatsApp pronto para chamar), os melhores
          clientes, faltas, assinantes, fidelidade, avaliações e a qualidade do cadastro.
        </p>
        <p className="text-[12px] text-ink-gold">Disponível nos planos com relatórios avançados — altere o plano da barbearia para liberar.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3.5">
      <nav aria-label="Relatórios de clientes" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max gap-1.5 pb-0.5 sm:w-auto sm:flex-wrap">
          {ABAS.map((a) => (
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

      <ProvedorDeExportacao value={onCsv}>
        <Conteudo key={aba} aba={aba} de={de} ate={ate} irPara={irPara} />
      </ProvedorDeExportacao>
    </div>
  )
}

function Conteudo({ aba, de, ate, irPara }: { aba: RelatorioClientesId; de: string; ate: string; irPara: (id: RelatorioClientesId) => void }) {
  const { data, isLoading, isError, error, refetch } = useRelatorioClientes(aba, de, ate)

  if (isError) return <QueryError error={error} onRetry={() => refetch()} />
  if (isLoading || !data) return <Carregando />

  const telas: { [K in RelatorioClientesId]: (d: RelatoriosDeClientes[K]) => ReactNode } = {
    panorama: (d) => <Panorama dados={d} irPara={irPara} />,
    retencao: (d) => <Retencao dados={d} />,
    chame: (d) => <ChameDeVolta dados={d} />,
    valor: (d) => <MelhoresClientes dados={d} />,
    segmentos: (d) => <Segmentos dados={d} />,
    preferencias: (d) => <Preferencias dados={d} />,
    faltas: (d) => <Faltas dados={d} />,
    assinantes: (d) => <Assinantes dados={d} />,
    fidelidade: (d) => <Fidelidade dados={d} />,
    satisfacao: (d) => <Satisfacao dados={d} />,
    espera: (d) => <ListaEspera dados={d} />,
    cadastro: (d) => <Cadastro dados={d} />,
  }
  const tela = telas[aba] as (d: unknown) => ReactNode
  return <>{tela(data)}</>
}

function Carregando() {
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
