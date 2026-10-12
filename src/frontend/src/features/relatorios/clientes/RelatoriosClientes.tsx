import type { ReactNode } from 'react'
import { ComDados, GrupoDeRelatorios, type AbaDeRelatorio } from '../comum/GrupoDeRelatorios'
import type { Csv } from '../comum/exportar'
import { useRelatorioClientes, type RelatorioClientesId, type RelatoriosDeClientes } from './api'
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

const ABAS: AbaDeRelatorio<RelatorioClientesId>[] = [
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
  return (
    <GrupoDeRelatorios
      rotulo="Relatórios de clientes"
      chave={CHAVE_ABA}
      abas={ABAS}
      onCsv={onCsv}
      bloqueio={
        bloqueado
          ? {
              titulo: 'Relatórios de clientes',
              texto:
                'Acompanhe a carteira inteira: quem está ativo, quem voltou, quem passou do tempo de costume (com o WhatsApp pronto para chamar), os melhores clientes, faltas, assinantes, fidelidade, avaliações e a qualidade do cadastro.',
            }
          : null
      }
    >
      {(aba, irPara) => <Conteudo key={aba} aba={aba} de={de} ate={ate} irPara={irPara} />}
    </GrupoDeRelatorios>
  )
}

function Conteudo({ aba, de, ate, irPara }: { aba: RelatorioClientesId; de: string; ate: string; irPara: (id: RelatorioClientesId) => void }) {
  const consulta = useRelatorioClientes(aba, de, ate)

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
  return <ComDados consulta={consulta}>{(d) => tela(d)}</ComDados>
}
