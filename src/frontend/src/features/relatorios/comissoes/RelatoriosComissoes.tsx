import { useState, type ReactNode } from 'react'
import { useRelatorioPainel } from '../api'
import { ComDados, GrupoDeRelatorios, type AbaDeRelatorio } from '../comum/GrupoDeRelatorios'
import type { Csv } from '../comum/exportar'
import { Desempenho, Extrato, PorProfissional, PorServico } from './abas'
import type { ComissoesId, Extrato as DadosExtrato, RelatoriosDeComissoes } from './tipos'

const ABAS: AbaDeRelatorio<ComissoesId>[] = [
  { id: 'profissional', nome: 'Por profissional', pergunta: 'Quanto cada profissional produziu e quanto recebe de comissão.' },
  { id: 'extrato', nome: 'Extrato do profissional', pergunta: 'Os atendimentos que geraram a comissão de cada um, para conferir e entregar.' },
  { id: 'servico', nome: 'Por serviço', pergunta: 'Quanto cada serviço deixa para a casa depois da comissão.' },
  { id: 'desempenho', nome: 'Desempenho da equipe', pergunta: 'Como os profissionais se comparam em ocupação, retorno, nota, faltas e venda de produtos.' },
]

/** Relatórios › Comissões. Só a aba aberta é buscada. */
export function RelatoriosComissoes({ de, ate, onCsv }: { de: string; ate: string; onCsv: (csv: Csv | null) => void }) {
  return (
    <GrupoDeRelatorios rotulo="Relatórios de comissões" chave="navalha-relatorios-comissoes-aba" abas={ABAS} onCsv={onCsv}>
      {(aba) => (aba === 'extrato' ? <ExtratoComEscolha key={aba} de={de} ate={ate} /> : <Conteudo key={aba} aba={aba} de={de} ate={ate} />)}
    </GrupoDeRelatorios>
  )
}

function Conteudo({ aba, de, ate }: { aba: Exclude<ComissoesId, 'extrato'>; de: string; ate: string }) {
  const consulta = useRelatorioPainel<RelatoriosDeComissoes[typeof aba]>('comissoes', aba, de, ate)
  const telas: { [K in Exclude<ComissoesId, 'extrato'>]: (d: RelatoriosDeComissoes[K]) => ReactNode } = {
    profissional: (d) => <PorProfissional dados={d} />,
    servico: (d) => <PorServico dados={d} />,
    desempenho: (d) => <Desempenho dados={d} />,
  }
  const tela = telas[aba] as (d: unknown) => ReactNode
  return <ComDados consulta={consulta}>{(d) => tela(d)}</ComDados>
}

/** O extrato guarda o profissional escolhido (sem escolha, o servidor abre o de mais atendimentos). */
function ExtratoComEscolha({ de, ate }: { de: string; ate: string }) {
  const [profissional, setProfissional] = useState<string | null>(null)
  const consulta = useRelatorioPainel<DadosExtrato>('comissoes', 'extrato', de, ate, { profissional })
  return <ComDados consulta={consulta}>{(d) => <Extrato dados={d} escolher={setProfissional} />}</ComDados>
}
