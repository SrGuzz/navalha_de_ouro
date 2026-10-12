import { Link } from 'react-router-dom'
import type { CartaoFidelidade, Fidelidade as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt } from '../../comum/formato'
import { Cartao, Kpis, Pessoa, Regra, Tabela } from '../../comum/pecas'

function Selos({ selos, meta }: { selos: number; meta: number }) {
  const mostrar = Math.min(meta, 10)
  // Duas fileiras, como o cartão de papel (até 5 selos cabem numa só).
  const colunas = mostrar <= 5 ? mostrar : Math.ceil(mostrar / 2)
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" aria-label={`${selos} de ${meta} selos`} title={`${selos} de ${meta} selos`}>
      <span aria-hidden className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${colunas}, 0.5rem)` }}>
        {Array.from({ length: mostrar }, (_, i) => (
          <span key={i} className={i < Math.round((selos / meta) * mostrar) ? 'size-2 rounded-full bg-gold' : 'size-2 rounded-full border border-line-strong'} />
        ))}
      </span>
      <span className="text-[11.5px] text-muted-2 tabular-nums">
        {selos}/{meta}
      </span>
    </span>
  )
}

export function Fidelidade({ dados }: { dados: Dados }) {
  const { kpis, meta } = dados
  const linhas = (lista: CartaoFidelidade[]) =>
    lista.map((c) => [<Pessoa key="p" id={c.id} nome={c.nome} sub={c.telefone ?? undefined} />, <Selos key="s" selos={c.selos} meta={meta} />, fmt.ha(c.semVirDias)])

  useCsv({
    nome: 'clientes-fidelidade-perto-do-brinde',
    cabecalho: ['Cliente', 'Telefone', 'Selos', 'Faltam', 'Última visita (dias)'],
    linhas: dados.perto.map((c) => [c.nome, c.telefone, c.selos, c.faltam, c.semVirDias ?? '']),
  })

  return (
    <div className="flex flex-col gap-3.5">
      {!dados.ativa && (
        <div role="status" className="rounded-xl border border-gold/40 bg-gold/5 px-4 py-3 text-[12.5px] text-foreground/85">
          O cartão fidelidade está desligado. Ligue em{' '}
          <Link to="/admin/configuracoes?aba=fidelidade" className="font-semibold text-ink-gold hover:underline">
            Configurações › Fidelidade
          </Link>{' '}
          para voltar a dar selos. Os selos já ganhos continuam guardados.
        </div>
      )}
      <Kpis
        itens={[
          { rotulo: 'Selos dados no período', valor: fmt.num(kpis.selosNoPeriodo, 0), detalhe: 'atendimentos que contam selo' },
          { rotulo: 'Cartões completos', valor: fmt.num(kpis.cartoesCompletos, 0), detalhe: 'com o brinde para usar' },
          { rotulo: 'Perto do brinde', valor: fmt.num(kpis.perto, 0), detalhe: 'faltam 1 ou 2 selos' },
          { rotulo: 'Créditos em aberto', valor: fmt.brl(kpis.creditosTotal), detalhe: `${kpis.creditosClientes} clientes com saldo` },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <Cartao titulo="Perto do brinde" subtitulo="Um bom motivo para chamar: faltam 1 ou 2 selos" corpo={false}>
          <Tabela cabecalho={['Cliente', 'Cartão', 'Última visita']} vazio="Ninguém a 1 ou 2 selos do brinde." linhas={linhas(dados.perto)} />
        </Cartao>
        <Cartao titulo="Cartão completo" subtitulo="Têm o brinde para usar no próximo atendimento" corpo={false}>
          <Tabela cabecalho={['Cliente', 'Cartão', 'Última visita']} vazio="Nenhum cartão completo esperando o brinde." linhas={linhas(dados.completos)} />
        </Cartao>
      </div>

      <Cartao titulo="Créditos parados" subtitulo="Saldo que o cliente ainda pode usar (de cancelamentos dentro do prazo)" corpo={false}>
        <Tabela
          cabecalho={['Cliente', 'Crédito', 'Última visita']}
          alinharDireita={[1]}
          vazio="Nenhum cliente com crédito."
          linhas={dados.creditos.map((c) => [<Pessoa key="p" id={c.id} nome={c.nome} sub={c.telefone ?? undefined} />, <b key="c" className="text-ink">{fmt.brl(c.creditos)}</b>, fmt.ha(c.semVirDias)])}
        />
      </Cartao>

      <Regra>Cartão de {meta} selos. O selo é dado ao concluir um atendimento de serviço que conta selo (escolhido em Serviços).</Regra>
    </div>
  )
}
