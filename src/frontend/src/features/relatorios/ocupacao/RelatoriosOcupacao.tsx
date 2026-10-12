import type { ReactNode } from 'react'
import { useRelatorioPainel } from '../api'
import { ComDados, GrupoDeRelatorios, type AbaDeRelatorio } from '../comum/GrupoDeRelatorios'
import type { Csv } from '../comum/exportar'
import { Antecedencia, Mapa, Perdas, Proximos, Taxa } from './abas'
import type { OcupacaoId, RelatoriosDeOcupacao } from './tipos'

const ABAS: AbaDeRelatorio<OcupacaoId>[] = [
  { id: 'taxa', nome: 'Taxa de ocupação', pergunta: 'Quanto da agenda foi vendido e quanto ficou parado.' },
  { id: 'mapa', nome: 'Mapa da semana', pergunta: 'Em que dias e horários a agenda lota e onde sobra espaço.' },
  { id: 'proximos', nome: 'Próximos dias', pergunta: 'Quantos horários ainda estão livres nos próximos 7 dias para vender.' },
  { id: 'antecedencia', nome: 'Antecedência', pergunta: 'Com quanto tempo os clientes marcam e quando a agenda de cada dia enche.' },
  { id: 'perdas', nome: 'Horas perdidas', pergunta: 'Quanto da agenda se perdeu com faltas, cancelamentos em cima da hora e folgas.' },
]

/** Relatórios › Ocupação. Só a aba aberta é buscada. */
export function RelatoriosOcupacao({ de, ate, onCsv }: { de: string; ate: string; onCsv: (csv: Csv | null) => void }) {
  return (
    <GrupoDeRelatorios rotulo="Relatórios de ocupação" chave="navalha-relatorios-ocupacao-aba" abas={ABAS} onCsv={onCsv}>
      {(aba) => <Conteudo key={aba} aba={aba} de={de} ate={ate} />}
    </GrupoDeRelatorios>
  )
}

function Conteudo({ aba, de, ate }: { aba: OcupacaoId; de: string; ate: string }) {
  const consulta = useRelatorioPainel<RelatoriosDeOcupacao[typeof aba]>('ocupacao', aba, de, ate)
  const telas: { [K in OcupacaoId]: (d: RelatoriosDeOcupacao[K]) => ReactNode } = {
    taxa: (d) => <Taxa dados={d} />,
    mapa: (d) => <Mapa dados={d} />,
    proximos: (d) => <Proximos dados={d} />,
    antecedencia: (d) => <Antecedencia dados={d} />,
    perdas: (d) => <Perdas dados={d} />,
  }
  const tela = telas[aba] as (d: unknown) => ReactNode
  return <ComDados consulta={consulta}>{(d) => tela(d)}</ComDados>
}
