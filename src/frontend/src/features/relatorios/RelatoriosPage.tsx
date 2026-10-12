import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Lock } from 'lucide-react'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { PageHeader } from '@/components/shared/PageHeader'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { baixarCsv } from '@/lib/csv'
import { cn } from '@/lib/utils'
import { useRelatorios } from './api'
import { RelatoriosAssinaturas } from './assinaturas/RelatoriosAssinaturas'
import { RelatoriosClientes } from './clientes/RelatoriosClientes'
import { RelatoriosComissoes } from './comissoes/RelatoriosComissoes'
import { Carregando } from './comum/GrupoDeRelatorios'
import type { Csv } from './comum/exportar'
import { RelatoriosFaturamento } from './faturamento/RelatoriosFaturamento'
import { RelatoriosOcupacao } from './ocupacao/RelatoriosOcupacao'
import { RelatoriosProdutos } from './produtos/RelatoriosProdutos'

type Grupo = 'faturamento' | 'ocupacao' | 'comissoes' | 'clientes' | 'assinaturas' | 'produtos'

const GRUPOS: { id: Grupo; nome: string; avancado: boolean }[] = [
  { id: 'faturamento', nome: 'Faturamento', avancado: false },
  { id: 'ocupacao', nome: 'Ocupação', avancado: false },
  { id: 'comissoes', nome: 'Comissões', avancado: false },
  { id: 'clientes', nome: 'Clientes', avancado: true },
  { id: 'assinaturas', nome: 'Assinaturas', avancado: true },
  { id: 'produtos', nome: 'Produtos', avancado: true },
]

const CHAVE_GRUPO = 'navalha-relatorios-grupo'

function grupoLembrado(): Grupo {
  try {
    const salvo = localStorage.getItem(CHAVE_GRUPO)
    return GRUPOS.some((g) => g.id === salvo) ? (salvo as Grupo) : 'faturamento'
  } catch {
    return 'faturamento'
  }
}

function capitalizar(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function RelatoriosPage() {
  const meses = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const d = subMonths(startOfMonth(new Date()), i)
        return {
          key: format(d, 'yyyy-MM'),
          label: capitalizar(format(d, "MMMM 'de' yyyy", { locale: ptBR })),
          de: format(startOfMonth(d), 'yyyy-MM-dd'),
          ate: format(endOfMonth(d), 'yyyy-MM-dd'),
        }
      }),
    [],
  )

  // Link de outra tela (ex.: Despesas › "Ver o lucro do mês"): ?grupo=faturamento&aba=lucro&mes=2026-10.
  const [params] = useSearchParams()
  const [pedido] = useState(() => ({ grupo: params.get('grupo'), aba: params.get('aba'), mes: params.get('mes') }))
  const [mesKey, setMesKey] = useState(() => (meses.some((m) => m.key === pedido.mes) ? (pedido.mes as string) : meses[0].key))
  const [grupo, setGrupo] = useState<Grupo>(() => (GRUPOS.some((g) => g.id === pedido.grupo) ? (pedido.grupo as Grupo) : grupoLembrado()))
  // O CSV vem da subaba aberta (cada uma sabe o que exportar).
  const [csv, setCsv] = useState<Csv | null>(null)
  const mes = meses.find((m) => m.key === mesKey)!

  const { data: acesso, isError: acessoFalhou } = useRelatorios(mes.de, mes.ate)
  const bloqueado = (id: Grupo) => acesso?.bloqueados.includes(id) ?? false
  const atual = GRUPOS.find((g) => g.id === grupo)!
  // Sem saber ainda o que o plano libera, um relatório avançado espera (em vez de mostrar erro de acesso).
  const esperandoAcesso = atual.avancado && !acesso && !acessoFalhou
  const podeExportar = !bloqueado(grupo) && csv !== null && csv.linhas.length > 0

  function escolher(id: Grupo) {
    setGrupo(id)
    try {
      localStorage.setItem(CHAVE_GRUPO, id)
    } catch {
      // Sem armazenamento: só não lembra a aba na próxima visita.
    }
  }

  function exportar() {
    if (!csv) return
    const arquivo = `${csv.nome}_${mes.key}.csv`
    baixarCsv(arquivo, csv.cabecalho, csv.linhas)
    toast.success(`Relatório exportado — ${arquivo}`)
  }

  const props = { de: mes.de, ate: mes.ate, onCsv: setCsv }

  return (
    <div>
      <PageHeader
        title="Relatórios"
        subtitle={`Período: ${format(new Date(`${mes.de}T00:00:00`), 'dd/MM')} — ${format(new Date(`${mes.ate}T00:00:00`), 'dd/MM/yyyy')}`}
        actions={
          <>
            <Select value={mesKey} onValueChange={setMesKey}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {meses.map((m) => (
                  <SelectItem key={m.key} value={m.key}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              onClick={exportar}
              disabled={!podeExportar}
              className="rounded-lg border border-border px-3.5 py-2 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold disabled:pointer-events-none disabled:opacity-40"
            >
              ↓ Exportar CSV
            </button>
          </>
        }
      />

      <div role="tablist" aria-label="Grupos de relatórios" className="mb-4 flex w-fit max-w-full flex-wrap gap-1.5 rounded-lg border border-border bg-surface-1 p-1">
        {GRUPOS.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={g.id === grupo}
            onClick={() => escolher(g.id)}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-semibold whitespace-nowrap sm:px-4',
              g.id === grupo ? 'bg-gold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {bloqueado(g.id) && <Lock className="size-3" aria-label="Relatório avançado" />}
            {g.nome}
          </button>
        ))}
      </div>

      {esperandoAcesso ? (
        <Carregando />
      ) : grupo === 'faturamento' ? (
        <RelatoriosFaturamento key={grupo} {...props} abaInicial={pedido.grupo === 'faturamento' ? pedido.aba : null} />
      ) : grupo === 'ocupacao' ? (
        <RelatoriosOcupacao key={grupo} {...props} />
      ) : grupo === 'comissoes' ? (
        <RelatoriosComissoes key={grupo} {...props} />
      ) : grupo === 'clientes' ? (
        <RelatoriosClientes key={grupo} {...props} bloqueado={bloqueado('clientes')} />
      ) : grupo === 'assinaturas' ? (
        <RelatoriosAssinaturas key={grupo} {...props} bloqueado={bloqueado('assinaturas')} />
      ) : (
        <RelatoriosProdutos key={grupo} {...props} bloqueado={bloqueado('produtos')} />
      )}
    </div>
  )
}
