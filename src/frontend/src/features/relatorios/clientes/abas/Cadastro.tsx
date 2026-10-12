import { Link } from 'react-router-dom'
import type { Cadastro as Dados } from '../api'
import { useCsv } from '../../comum/exportar'
import { fmt } from '../../comum/formato'
import { Barras, Cartao, Kpis, Pessoa, Pill, Regra, Tabela, Vazio } from '../../comum/pecas'

export function Cadastro({ dados }: { dados: Dados }) {
  const { kpis } = dados

  useCsv({
    nome: 'clientes-cadastros-incompletos',
    cabecalho: ['Cliente', 'Falta', 'Cliente desde', 'Visitas'],
    linhas: dados.incompletos.map((c) => [c.nome, c.falta.join(' e '), c.desde, c.visitas]),
  })

  return (
    <div className="flex flex-col gap-3.5">
      <Kpis
        itens={[
          { rotulo: 'Clientes cadastrados', valor: fmt.num(kpis.total, 0) },
          { rotulo: 'Telefone verificado', valor: fmt.pct(kpis.telefoneVerificado), detalhe: `${fmt.pct(kpis.comTelefone)} têm telefone` },
          { rotulo: 'Com e-mail', valor: fmt.pct(kpis.comEmail), detalhe: 'para avisos e recuperar a senha' },
          { rotulo: 'Com CPF', valor: fmt.pct(kpis.comCpf), detalhe: 'necessário para pagar com PIX' },
          { rotulo: 'Cadastros incompletos', valor: fmt.num(kpis.incompletos, 0), detalhe: 'sem telefone ou sem e-mail', tom: kpis.incompletos ? 'alerta' : undefined },
          { rotulo: 'Possíveis duplicados', valor: fmt.num(kpis.duplicados, 0), detalhe: 'grupos de fichas parecidas', tom: kpis.duplicados ? 'alerta' : undefined },
        ]}
      />

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Cartao titulo="Completude das fichas" subtitulo={`${fmt.num(kpis.total, 0)} clientes`}>
          <Barras
            max={100}
            itens={[
              { nome: 'Telefone', valor: kpis.comTelefone ?? 0, rotulo: fmt.pct(kpis.comTelefone), tom: 'ok' },
              { nome: 'Telefone verificado', valor: kpis.telefoneVerificado ?? 0, rotulo: fmt.pct(kpis.telefoneVerificado), tom: 'ok' },
              { nome: 'E-mail', valor: kpis.comEmail ?? 0, rotulo: fmt.pct(kpis.comEmail) },
              { nome: 'CPF', valor: kpis.comCpf ?? 0, rotulo: fmt.pct(kpis.comCpf), tom: 'alerta' },
            ]}
          />
        </Cartao>
        <Cartao titulo="Para completar" subtitulo="Os mais recentes primeiro · clique para abrir a ficha" corpo={false}>
          <Tabela
            cabecalho={['Cliente', 'Falta', 'Cliente desde', 'Visitas']}
            alinharDireita={[3]}
            vazio="Todos os cadastros têm telefone e e-mail."
            linhas={dados.incompletos.map((c) => [
              <Pessoa key="p" id={c.id} nome={c.nome} />,
              <span key="f" className="flex flex-wrap gap-1">
                {c.falta.map((f) => (
                  <Pill key={f} tom="alerta">
                    {f}
                  </Pill>
                ))}
              </span>,
              fmt.data(c.desde),
              c.visitas,
            ])}
          />
        </Cartao>
      </div>

      <Cartao titulo="Possíveis duplicados" subtitulo="Mesmo nome ou mesmo telefone em fichas diferentes">
        {dados.duplicados.length === 0 ? (
          <Vazio>Nenhuma ficha parecida encontrada.</Vazio>
        ) : (
          <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {dados.duplicados.map((g, i) => (
              <li key={i} className="rounded-lg border border-border bg-surface-1/60 px-3.5 py-2.5">
                <div className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">{g.motivo === 'nome' ? 'Mesmo nome' : 'Mesmo telefone'}</div>
                <ul className="flex flex-col gap-1">
                  {g.clientes.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                      <Link to={`/admin/clientes/${encodeURIComponent(c.id)}`} className="truncate font-semibold text-ink hover:text-ink-gold">
                        {c.nome}
                      </Link>
                      <span className="flex-none text-muted-2 tabular-nums">
                        {c.telefone ?? 'sem telefone'} · {c.visitas} {c.visitas === 1 ? 'visita' : 'visitas'}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Cartao>

      <Regra>Fichas duplicadas dividem o histórico do cliente entre duas contas e atrapalham os outros relatórios. Confira nas fichas qual é a certa.</Regra>
    </div>
  )
}
