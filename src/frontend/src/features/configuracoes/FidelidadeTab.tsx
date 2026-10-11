import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Award, Gift, Lightbulb, Scissors, Stamp } from 'lucide-react'
import { AvisoAlteracoesNaoSalvas } from '@/components/shared/AvisoAlteracoesNaoSalvas'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'
import type { FidelidadeConfig } from '@/types/domain'
import { useFidelidadeSettings, useUpdateFidelidadeSettings } from './api'
import { BarraDeAcoes, CarregandoConfig, EscolhaConfig, LayoutConfig, LinhaAlternar, NotaConfig, PassosConfig, ResumoConfig, SecaoConfig } from './ui'

const METAS = [5, 8, 10, 12, 15]
const META_MIN = 3
const META_MAX = 30
/** Selos já ganhos no exemplo da prévia. */
const SELOS_EXEMPLO = 3

/**
 * Cartão fidelidade: a barbearia decide se oferece e quantos selos completam o
 * cartão. Quais serviços contam selo é definido em cada serviço.
 */
export function FidelidadeTab() {
  const { data, isLoading, isError, error, refetch } = useFidelidadeSettings()
  const salvar = useUpdateFidelidadeSettings()
  const [rascunho, setRascunho] = useState<FidelidadeConfig | null>(null)
  const atual = rascunho ?? data ?? null
  const alterado = !!rascunho && !!data && (rascunho.ativa !== data.ativa || rascunho.meta !== data.meta)

  if (isError) return <QueryError error={error} onRetry={() => refetch()} />
  if (isLoading || !atual) return <CarregandoConfig />

  const set = (patch: Partial<FidelidadeConfig>) => setRascunho({ ...(atual as FidelidadeConfig), ...patch })
  const metaValida = Number.isInteger(atual.meta) && atual.meta >= META_MIN && atual.meta <= META_MAX

  function onSalvar() {
    if (!alterado || !metaValida || salvar.isPending) return
    salvar.mutate(atual as FidelidadeConfig, {
      onSuccess: () => {
        toast.success('Fidelidade atualizada')
        setRascunho(null)
      },
      onError: () => setRascunho(null),
    })
  }

  return (
    <div>
      <LayoutConfig
        resumo={
          <>
            <ResumoConfig icone={Award} titulo="Prévia do cartão" descricao="Como o cliente vê o cartão na conta dele.">
              <div
                className={cn(
                  'rounded-xl border border-gold/30 bg-gradient-to-br from-gold/12 to-transparent p-4 transition-opacity',
                  !atual.ativa && 'opacity-45',
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold tracking-wide text-ink-gold uppercase">Cartão fidelidade</div>
                    <div className="mt-0.5 text-[13px] font-bold text-ink">
                      {metaValida ? `${SELOS_EXEMPLO} de ${atual.meta} selos` : '—'}
                    </div>
                  </div>
                  <Gift className="size-6 text-gold" aria-hidden />
                </div>
                <div className="mt-3 grid grid-cols-5 gap-2" aria-hidden>
                  {Array.from({ length: metaValida ? atual.meta : 0 }, (_, i) => (
                    <span
                      key={i}
                      className={cn(
                        'flex aspect-square items-center justify-center rounded-full border',
                        i < SELOS_EXEMPLO ? 'border-gold bg-gold text-primary-foreground' : 'border-line-strong bg-surface-2',
                      )}
                    >
                      {i < SELOS_EXEMPLO && <Scissors className="size-3.5" strokeWidth={2} />}
                    </span>
                  ))}
                </div>
                <div className="mt-3 text-[12px] text-muted-foreground">
                  Ao completar: <b className="text-ink">1 corte grátis</b>
                </div>
              </div>
              {!atual.ativa && <p className="mt-2.5 text-[12px] text-muted-2">Desligado, o cartão não aparece para clientes nem para a equipe.</p>}
            </ResumoConfig>
            <PassosConfig
              icone={Lightbulb}
              titulo="Como funciona"
              passos={[
                { titulo: 'O cliente é atendido', texto: 'Cada atendimento concluído de um serviço que conta selo vale um selo.' },
                { titulo: 'O cartão vai enchendo', texto: 'Ele acompanha os selos na conta dele e a equipe vê na ficha do cliente.' },
                { titulo: 'Cartão completo', texto: 'O próximo corte sai grátis e um cartão novo começa.' },
              ]}
            />
          </>
        }
      >
        <SecaoConfig id="fidelidade-cartao" icone={Award} titulo="Cartão fidelidade" descricao="Recompense quem volta sempre.">
          <LinhaAlternar
            icone={Gift}
            titulo="Oferecer cartão fidelidade"
            texto="O cliente ganha um selo a cada atendimento concluído de um serviço que conta selo. Desligado, o cartão some para clientes e equipe — os selos já ganhos ficam guardados."
            checked={atual.ativa}
            onCheckedChange={(v) => set({ ativa: v })}
            disabled={salvar.isPending}
          />
        </SecaoConfig>

        <SecaoConfig
          id="fidelidade-selos"
          icone={Stamp}
          titulo="Selos para completar o cartão"
          descricao="Ao completar, o cliente ganha 1 corte grátis."
          className={cn(!atual.ativa && 'opacity-60')}
        >
          <div className="flex flex-wrap items-center gap-2" aria-disabled={!atual.ativa || undefined}>
            <EscolhaConfig
              rotulo="Selos para completar o cartão"
              opcoes={METAS.map((m) => ({ valor: m, rotulo: `${m} selos` }))}
              valor={atual.meta}
              onChange={(m) => set({ meta: m })}
              disabled={!atual.ativa || salvar.isPending}
            />
            <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
              Outro:
              <input
                type="number"
                inputMode="numeric"
                min={META_MIN}
                max={META_MAX}
                aria-label="Quantidade de selos"
                aria-invalid={!metaValida || undefined}
                value={Number.isNaN(atual.meta) ? '' : atual.meta}
                disabled={!atual.ativa || salvar.isPending}
                onChange={(e) => set({ meta: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                className={cn(
                  'h-9 w-18 rounded-lg border bg-surface-3 px-2.5 text-foreground outline-none focus:border-gold disabled:cursor-not-allowed disabled:opacity-50',
                  metaValida ? 'border-border' : 'border-red',
                )}
              />
            </label>
          </div>
          {!metaValida && (
            <p role="alert" className="mt-2 text-[12px] text-red-soft">
              Use de {META_MIN} a {META_MAX} selos.
            </p>
          )}
          <div className="mt-4">
            <NotaConfig tom="info" titulo="Quais serviços contam selo?">
              Você escolhe em{' '}
              <Link to="/admin/servicos" className="font-semibold text-gold hover:underline">
                Serviços
              </Link>
              , ao editar cada um.
            </NotaConfig>
          </div>
        </SecaoConfig>
      </LayoutConfig>

      <BarraDeAcoes
        alterado={alterado}
        salvando={salvar.isPending}
        onSalvar={onSalvar}
        onCancelar={() => setRascunho(null)}
        podeSalvar={alterado && metaValida}
        rotuloSalvar="Salvar fidelidade"
      />
      <AvisoAlteracoesNaoSalvas
        ativo={alterado}
        mensagem="Você alterou o cartão fidelidade e ainda não salvou. Se sair agora, as alterações serão perdidas."
      />
    </div>
  )
}
