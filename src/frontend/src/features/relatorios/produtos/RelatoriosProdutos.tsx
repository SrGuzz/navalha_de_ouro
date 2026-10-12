import type { ReactNode } from 'react'
import { useRelatorioPainel } from '../api'
import { ComDados, GrupoDeRelatorios, type AbaDeRelatorio } from '../comum/GrupoDeRelatorios'
import type { Csv } from '../comum/exportar'
import { Equipe, Estoque, Margem, Parados, Vendas } from './abas'
import type { ProdutosId, RelatoriosDeProdutos } from './tipos'

const ABAS: AbaDeRelatorio<ProdutosId>[] = [
  { id: 'vendas', nome: 'Vendas', pergunta: 'Quanto se vendeu de produtos e quais saem mais.' },
  { id: 'estoque', nome: 'Estoque', pergunta: 'O que está acabando, quanto há em estoque e o que comprar.' },
  { id: 'margem', nome: 'Margem', pergunta: 'Quais produtos dão mais lucro e quais estão com preço baixo.' },
  { id: 'parados', nome: 'Parados', pergunta: 'Quais produtos não vendem e quanto dinheiro está preso neles.' },
  { id: 'equipe', nome: 'Venda por profissional', pergunta: 'Quem da equipe mais vende produtos.' },
]

/** Relatórios › Produtos (relatório avançado). Só a aba aberta é buscada. */
export function RelatoriosProdutos({ de, ate, bloqueado, onCsv }: { de: string; ate: string; bloqueado: boolean; onCsv: (csv: Csv | null) => void }) {
  return (
    <GrupoDeRelatorios
      rotulo="Relatórios de produtos"
      chave="navalha-relatorios-produtos-aba"
      abas={ABAS}
      onCsv={onCsv}
      bloqueio={
        bloqueado
          ? {
              titulo: 'Relatórios de produtos',
              texto: 'Veja os produtos mais vendidos e o lucro de cada um, o que está acabando e quanto comprar, a margem, o que está parado e quem da equipe mais vende.',
            }
          : null
      }
    >
      {(aba) => <Conteudo key={aba} aba={aba} de={de} ate={ate} />}
    </GrupoDeRelatorios>
  )
}

function Conteudo({ aba, de, ate }: { aba: ProdutosId; de: string; ate: string }) {
  const consulta = useRelatorioPainel<RelatoriosDeProdutos[typeof aba]>('produtos', aba, de, ate)
  const telas: { [K in ProdutosId]: (d: RelatoriosDeProdutos[K]) => ReactNode } = {
    vendas: (d) => <Vendas dados={d} />,
    estoque: (d) => <Estoque dados={d} />,
    margem: (d) => <Margem dados={d} />,
    parados: (d) => <Parados dados={d} />,
    equipe: (d) => <Equipe dados={d} />,
  }
  const tela = telas[aba] as (d: unknown) => ReactNode
  return <ComDados consulta={consulta}>{(d) => tela(d)}</ComDados>
}
