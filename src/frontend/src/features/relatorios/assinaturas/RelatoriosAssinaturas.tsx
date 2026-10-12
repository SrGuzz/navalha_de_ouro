import type { ReactNode } from 'react'
import { useRelatorioPainel } from '../api'
import { ComDados, GrupoDeRelatorios, type AbaDeRelatorio } from '../comum/GrupoDeRelatorios'
import type { Csv } from '../comum/exportar'
import { Cobrancas, Permanencia, Recorrente, Rentabilidade } from './abas'
import type { AssinaturasId, RelatoriosDeAssinaturas } from './tipos'

const ABAS: AbaDeRelatorio<AssinaturasId>[] = [
  { id: 'recorrente', nome: 'Receita recorrente', pergunta: 'Quanto os planos garantem por mês e quantos assinantes entraram e saíram.' },
  { id: 'cobrancas', nome: 'Cobranças', pergunta: 'As mensalidades estão sendo pagas? Quem está atrasado e quanto vai entrar.' },
  { id: 'rentabilidade', nome: 'Rentabilidade dos planos', pergunta: 'Cada plano se paga, ou o assinante usa mais do que paga?' },
  { id: 'permanencia', nome: 'Permanência', pergunta: 'Quanto tempo os assinantes ficam e quanto rendem até sair.' },
]

/** Relatórios › Assinaturas (relatório avançado). Só a aba aberta é buscada. */
export function RelatoriosAssinaturas({ de, ate, bloqueado, onCsv }: { de: string; ate: string; bloqueado: boolean; onCsv: (csv: Csv | null) => void }) {
  return (
    <GrupoDeRelatorios
      rotulo="Relatórios de assinaturas"
      chave="navalha-relatorios-assinaturas-aba"
      abas={ABAS}
      onCsv={onCsv}
      bloqueio={
        bloqueado
          ? {
              titulo: 'Relatórios de assinaturas',
              texto:
                'Acompanhe a receita recorrente de cada plano, quem entrou e quem saiu, as mensalidades atrasadas e a vencer, se cada plano se paga e quanto tempo os assinantes ficam.',
            }
          : null
      }
    >
      {(aba) => <Conteudo key={aba} aba={aba} de={de} ate={ate} />}
    </GrupoDeRelatorios>
  )
}

function Conteudo({ aba, de, ate }: { aba: AssinaturasId; de: string; ate: string }) {
  const consulta = useRelatorioPainel<RelatoriosDeAssinaturas[typeof aba]>('assinaturas', aba, de, ate)
  const telas: { [K in AssinaturasId]: (d: RelatoriosDeAssinaturas[K]) => ReactNode } = {
    recorrente: (d) => <Recorrente dados={d} />,
    cobrancas: (d) => <Cobrancas dados={d} />,
    rentabilidade: (d) => <Rentabilidade dados={d} />,
    permanencia: (d) => <Permanencia dados={d} />,
  }
  const tela = telas[aba] as (d: unknown) => ReactNode
  return <ComDados consulta={consulta}>{(d) => tela(d)}</ComDados>
}
