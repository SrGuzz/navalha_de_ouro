import type { ReactNode } from 'react'
import { useRelatorioPainel } from '../api'
import { ComDados, GrupoDeRelatorios, type AbaDeRelatorio } from '../comum/GrupoDeRelatorios'
import type { Csv } from '../comum/exportar'
import { Caixa, Diario, Formas, Itens, Lucro, Receber, Resumo } from './abas'
import type { FaturamentoId, RelatoriosDeFaturamento } from './tipos'

const ABAS: AbaDeRelatorio<FaturamentoId>[] = [
  { id: 'resumo', nome: 'Resumo', pergunta: 'Quanto entrou, de onde veio e como está em relação ao período anterior.' },
  { id: 'lucro', nome: 'Lucro', pergunta: 'Quanto sobrou: a receita menos as comissões e as despesas lançadas.' },
  { id: 'diario', nome: 'Dia a dia', pergunta: 'Quais dias vendem mais e como o período está andando contra o anterior.' },
  { id: 'itens', nome: 'Serviços e produtos', pergunta: 'O que mais traz dinheiro: serviços, adicionais e produtos.' },
  { id: 'formas', nome: 'Formas de pagamento', pergunta: 'Como os clientes pagam, quanto veio pelo site e quanto foi estornado.' },
  { id: 'caixa', nome: 'Caixa', pergunta: 'Os fechamentos de caixa bateram? Quanto saiu em sangrias.' },
  { id: 'receber', nome: 'A receber', pergunta: 'Quanto ainda deve entrar até o fim do mês.' },
]

/** Relatórios › Faturamento. Só a aba aberta é buscada. */
export function RelatoriosFaturamento({ de, ate, onCsv, abaInicial }: { de: string; ate: string; onCsv: (csv: Csv | null) => void; abaInicial?: string | null }) {
  return (
    <GrupoDeRelatorios rotulo="Relatórios de faturamento" chave="navalha-relatorios-faturamento-aba" abas={ABAS} onCsv={onCsv} inicial={abaInicial}>
      {(aba) => <Conteudo key={aba} aba={aba} de={de} ate={ate} />}
    </GrupoDeRelatorios>
  )
}

function Conteudo({ aba, de, ate }: { aba: FaturamentoId; de: string; ate: string }) {
  const consulta = useRelatorioPainel<RelatoriosDeFaturamento[typeof aba]>('faturamento', aba, de, ate)
  const telas: { [K in FaturamentoId]: (d: RelatoriosDeFaturamento[K]) => ReactNode } = {
    resumo: (d) => <Resumo dados={d} />,
    lucro: (d) => <Lucro dados={d} />,
    diario: (d) => <Diario dados={d} />,
    itens: (d) => <Itens dados={d} />,
    formas: (d) => <Formas dados={d} />,
    caixa: (d) => <Caixa dados={d} />,
    receber: (d) => <Receber dados={d} />,
  }
  const tela = telas[aba] as (d: unknown) => ReactNode
  return <ComDados consulta={consulta}>{(d) => tela(d)}</ComDados>
}
