import type { Barbeiro, ProfessionalRule } from '@/types/domain'
import { ANY_PROFESSIONAL, resumirRegraProfissionais } from './professional-rules'
import { Input } from '@/components/ui/input'

export function ProfessionalRuleEditor({
  value = ANY_PROFESSIONAL,
  onChange,
  profissionais,
  loading,
  error,
  retry,
}: {
  value?: ProfessionalRule
  onChange: (rule: ProfessionalRule) => void
  profissionais: Barbeiro[]
  loading: boolean
  error: boolean
  retry: () => void
}) {
  const ativos = profissionais.filter((p) => p.ativo)
  const idsExistentes = [...value.barberIds, ...value.groups.flatMap((g) => g.barberIds)]
  const indisponiveis = idsExistentes.filter((id) => !ativos.some((p) => p.id === id))
  const choices = (selected: string[], change: (ids: string[]) => void, groupIndex?: number) => (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {ativos.map((p) => (
        <label key={p.id} className="flex min-w-0 items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={selected.includes(p.id)}
            disabled={
              groupIndex !== undefined && value.groups.some((g, i) => i !== groupIndex && g.barberIds.includes(p.id))
            }
            onChange={(e) => change(e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id))}
          />
          {p.nome}
        </label>
      ))}
      {selected
        .filter((id) => !ativos.some((p) => p.id === id))
        .map((id) => (
          <label key={id} className="flex items-center gap-2 text-xs text-red-soft">
            <input type="checkbox" checked onChange={() => change(selected.filter((v) => v !== id))} />
            Profissional indisponível (remover)
          </label>
        ))}
    </div>
  )
  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 text-xs font-semibold">Com quais profissionais?</legend>
      <select
        aria-label="Regra de profissionais"
        value={value.mode}
        className="w-full min-w-0 rounded-md border border-border bg-background p-2 text-xs"
        onChange={(e) =>
          onChange({
            mode: e.target.value as ProfessionalRule['mode'],
            barberIds: value.barberIds,
            groups: value.groups,
          })
        }
      >
        <option value="any">Qualquer profissional</option>
        <option value="selected">Escolher profissionais</option>
        <option value="flexible">Avançado: limitar uso com alguns profissionais</option>
        <option value="separate">Avançado: reservar cotas por grupo</option>
      </select>
      {value.mode !== 'any' &&
        (loading ? (
          <p role="status" className="text-xs">
            Carregando profissionais…
          </p>
        ) : error ? (
          <div role="alert" className="text-xs">
            Não foi possível carregar os profissionais.{' '}
            <button type="button" className="underline" onClick={retry}>
              Tentar novamente
            </button>
          </div>
        ) : (
          <>
            {value.mode === 'selected' ? (
              choices(value.barberIds, (barberIds) => onChange({ ...value, barberIds }))
            ) : (
              <>
              <p className="text-xs text-muted-foreground">Cada profissional pode participar de apenas um grupo por serviço. Os já selecionados em outro grupo ficam indisponíveis.</p>
                <p className="text-xs text-muted-foreground">
                  {value.mode === 'flexible'
                    ? 'Todos compartilham o total do serviço. Limite apenas os profissionais que precisam de um teto; os demais podem usar todo o saldo.'
                    : 'Divida o total do serviço em cotas reservadas. Profissionais do mesmo grupo compartilham sua cota; somente os grupos abaixo estão incluídos.'}
                </p>
                {value.groups.map((group, index) => (
                  <div key={group.id} className="space-y-2 rounded-md bg-surface-3 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs">
                        Grupo {index + 1} — usos por ciclo
                        <Input
                          aria-label={`Cota do grupo ${index + 1}`}
                          type="number"
                          min={1}
                          max={99}
                          className="w-16"
                          value={group.limit}
                          onChange={(e) =>
                            onChange({
                              ...value,
                              groups: value.groups.map((g, i) =>
                                i === index ? { ...g, limit: Number(e.target.value) } : g,
                              ),
                            })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="text-xs underline"
                        onClick={() =>
                          onChange({
                            ...value,
                            groups: value.groups.filter((_, i) => i !== index),
                          })
                        }
                      >
                        Remover grupo {index + 1}
                      </button>
                    </div>
                    {choices(
                      group.barberIds,
                      (barberIds) =>
                        onChange({
                          ...value,
                          groups: value.groups.map((g, i) => (i === index ? { ...g, barberIds } : g)),
                        }),
                      index,
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  className="text-xs font-semibold text-gold"
                  onClick={() =>
                    onChange({
                      ...value,
                      groups: [
                        ...value.groups,
                        {
                          id: `g-${crypto.randomUUID()}`,
                          barberIds: [],
                          limit: 1,
                        },
                      ],
                    })
                  }
                >
                  + Adicionar grupo
                </button>
              </>
            )}
            {!ativos.length && (
              <p className="text-xs">
                Nenhum profissional ativo disponível. Cadastre ou ative um profissional na Equipe.
              </p>
            )}
          </>
        ))}
      {indisponiveis.length > 0 && value.mode !== 'any' && (
        <p role="alert" className="text-xs text-red-soft">
          Há profissionais indisponíveis nesta regra. Remova-os ou reative-os antes de salvar.
        </p>
      )}
      <p aria-live="polite" className="break-words text-xs leading-relaxed text-muted-foreground">
        {resumirRegraProfissionais(value, profissionais)}
      </p>
      {value.mode !== 'any' && (
        <p className="text-xs text-muted-foreground">
          Benefícios com regras de profissionais não podem ser usados em outras unidades nesta versão.
        </p>
      )}
    </fieldset>
  )
}
