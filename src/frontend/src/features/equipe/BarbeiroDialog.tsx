import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { initials } from '@/lib/format'
import { DIAS_CURTOS, DIAS_LONGOS, formatarMinutos, rotuloEscala } from '@/lib/expediente'
import { useBarbeirosTodos, useCreateBarbeiro, useFotoBarbeiro, useUpdateBarbeiro } from '@/features/catalogo/api'
import { useBarbearia } from '@/features/configuracoes/api'
import { useSessionStore } from '@/store/session-store'
import type { Barbeiro } from '@/types/domain'
import { FotoEditavel } from '@/components/shared/FotoAvatar'

/** Meia em meia hora, das 6h às 23h. */
const OPCOES_HORA = Array.from({ length: 35 }, (_, i) => 360 + i * 30)

// Cores da identidade usada na agenda — a grade fica legível quando cada
// barbeiro tem um tom bem distinto dos demais.
const CORES = ['#C9A227', '#5B8DEF', '#3FA96F', '#B36AE2', '#D9534F', '#E08C3B']

const schema = z
  .object({
    nome: z.string().trim().min(3, 'Informe o nome do barbeiro'),
    iniciais: z.string().trim().max(4, 'No máximo 4 caracteres').optional(),
    cor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor inválida'),
    especialidades: z.string().trim().min(3, 'Informe ao menos uma especialidade'),
    diasTrabalho: z.array(z.number()).min(1, 'Selecione ao menos um dia de trabalho'),
    inicioMin: z.number(),
    fimMin: z.number(),
    // Intervalo diário (almoço): opcional, precisa caber dentro do expediente.
    temIntervalo: z.boolean(),
    intervaloInicioMin: z.number(),
    intervaloFimMin: z.number(),
    ativo: z.boolean(),
    // Acesso ao painel: quando ligado, o e-mail passa a ser obrigatório.
    darAcesso: z.boolean(),
    email: z.string().trim().optional(),
  })
  .refine((v) => v.fimMin > v.inicioMin, {
    path: ['fimMin'],
    message: 'O término deve ser depois do início',
  })
  .refine(
    (v) =>
      !v.temIntervalo ||
      (v.intervaloInicioMin > v.inicioMin && v.intervaloFimMin > v.intervaloInicioMin && v.intervaloFimMin < v.fimMin),
    { path: ['intervaloFimMin'], message: 'O intervalo precisa ficar dentro do expediente' },
  )
  .refine((v) => !v.darAcesso || z.string().email().safeParse(v.email ?? '').success, {
    path: ['email'],
    message: 'Informe um e-mail válido para o acesso',
  })

type FormValues = z.infer<typeof schema>

const PADRAO: FormValues = {
  nome: '',
  iniciais: '',
  cor: CORES[0],
  especialidades: '',
  diasTrabalho: [2, 3, 4, 5, 6],
  inicioMin: 540,
  fimMin: 1140,
  temIntervalo: false,
  intervaloInicioMin: 720,
  intervaloFimMin: 780,
  ativo: true,
  darAcesso: false,
  email: '',
}

export function BarbeiroDialog({
  open,
  onOpenChange,
  barbeiro,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  /** null = criar; preenchido = editar. */
  barbeiro: Barbeiro | null
}) {
  const editando = !!barbeiro
  const criar = useCreateBarbeiro()
  const atualizar = useUpdateBarbeiro()
  const { data: barbearia } = useBarbearia()

  // Dias em que a unidade não abre: o backend recusa a escala que os inclua, então
  // aqui eles ficam indisponíveis. Enquanto os horários não carregam, nada é
  // bloqueado (o backend continua sendo a garantia).
  const horarios = barbearia?.horarios
  const diaFechado = (dia: number) =>
    Array.isArray(horarios) && horarios.length > 0 ? !horarios[dia]?.aberto : false
  const diasFechadosLabel = (horarios ?? [])
    .map((h, dia) => (h?.aberto ? null : DIAS_LONGOS[dia]))
    .filter(Boolean)
    .join(' · ')

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: PADRAO })

  // Reabrir em outro barbeiro precisa recarregar o formulário.
  useEffect(() => {
    if (!open) return
    reset(
      barbeiro
        ? {
            nome: barbeiro.nome,
            iniciais: barbeiro.iniciais,
            cor: barbeiro.cor,
            especialidades: barbeiro.especialidades,
            diasTrabalho: barbeiro.diasTrabalho ?? [],
            inicioMin: barbeiro.inicioMin,
            fimMin: barbeiro.fimMin,
            temIntervalo: barbeiro.intervaloInicioMin != null && barbeiro.intervaloFimMin != null,
            intervaloInicioMin: barbeiro.intervaloInicioMin ?? 720,
            intervaloFimMin: barbeiro.intervaloFimMin ?? 780,
            ativo: barbeiro.ativo,
            // Acesso só é criado no cadastro; a edição não mexe em login.
            darAcesso: false,
            email: '',
          }
        : PADRAO,
    )
  }, [open, barbeiro, reset])

  const nome = watch('nome')
  const cor = watch('cor')
  const iniciaisDigitadas = watch('iniciais')
  const diasTrabalho = watch('diasTrabalho')
  const inicioMin = watch('inicioMin')
  const fimMin = watch('fimMin')
  const darAcesso = watch('darAcesso')
  const temIntervalo = watch('temIntervalo')
  // Criar login é ação do dono (o backend também recusa). Gerente cadastra só
  // o barbeiro, sem a opção de acesso.
  const podeDarAcesso = useSessionStore((s) => s.perfil) === 'dono'
  // Em branco o backend deriva do nome; aqui mostramos o mesmo resultado.
  const iniciaisPreview = (iniciaisDigitadas?.trim() || initials(nome || '')).toUpperCase()

  function onSubmit(values: FormValues) {
    const criarAcesso = !editando && podeDarAcesso && values.darAcesso
    const payload = {
      nome: values.nome,
      iniciais: values.iniciais?.trim() || undefined,
      cor: values.cor,
      especialidades: values.especialidades,
      diasTrabalho: values.diasTrabalho,
      inicioMin: values.inicioMin,
      fimMin: values.fimMin,
      intervaloInicioMin: values.temIntervalo ? values.intervaloInicioMin : null,
      intervaloFimMin: values.temIntervalo ? values.intervaloFimMin : null,
      ativo: values.ativo,
      ...(criarAcesso ? { criarAcesso: true, email: values.email?.trim() } : {}),
    }

    const aoConcluir = {
      onSuccess: () => {
        toast.success(
          editando
            ? `${values.nome} atualizado`
            : criarAcesso
              ? `${values.nome} adicionado. O convite vai para ${values.email?.trim()} em instantes; se não chegar, ele pode usar "Esqueci minha senha" no login do painel.`
              : `${values.nome} adicionado à equipe`,
        )
        onOpenChange(false)
      },
      // O handler global de mutação já exibe a mensagem do backend (ex.: tentar
      // desativar quem ainda tem agenda). Mantemos o diálogo aberto para
      // corrigir sem reescrever tudo.
      onError: () => {},
    }

    if (editando && barbeiro) atualizar.mutate({ id: barbeiro.id, patch: payload }, aoConcluir)
    else criar.mutate(payload, aoConcluir)
  }

  const salvando = criar.isPending || atualizar.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-110">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{editando ? 'Editar barbeiro' : 'Novo barbeiro'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div className="flex items-center gap-3.5">
            {barbeiro ? (
              <FotoDoBarbeiro barbeiro={barbeiro} iniciais={iniciaisPreview || '—'} cor={cor} />
            ) : (
              <div
                className="flex size-14 flex-none items-center justify-center rounded-full border-2 bg-surface-3 text-base font-bold"
                style={{ borderColor: cor, color: cor }}
              >
                {iniciaisPreview || '—'}
              </div>
            )}
            <div className="flex-1">
              <Label htmlFor="barbeiro-nome" className="mb-1.5 text-xs font-semibold">
                Nome
              </Label>
              <Input id="barbeiro-nome" {...register('nome')} />
              {errors.nome && <p className="mt-1 text-xs text-red-soft">{errors.nome.message}</p>}
            </div>
          </div>

          <div className="grid grid-cols-[1fr_2fr] gap-3">
            <div>
              <Label htmlFor="barbeiro-iniciais" className="mb-1.5 text-xs font-semibold">
                Iniciais
              </Label>
              <Input id="barbeiro-iniciais" maxLength={4} placeholder={initials(nome || '') || 'AB'} {...register('iniciais')} />
              {errors.iniciais && <p className="mt-1 text-xs text-red-soft">{errors.iniciais.message}</p>}
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Cor na agenda</Label>
              <Controller
                control={control}
                name="cor"
                render={({ field }) => (
                  <div className="flex items-center gap-1.5">
                    {CORES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Cor ${c}`}
                        onClick={() => field.onChange(c)}
                        className={cn(
                          'size-7 rounded-full border-2 transition-transform',
                          field.value.toUpperCase() === c ? 'scale-110 border-foreground' : 'border-transparent',
                        )}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                )}
              />
              {errors.cor && <p className="mt-1 text-xs text-red-soft">{errors.cor.message}</p>}
            </div>
          </div>

          <div>
            <Label htmlFor="barbeiro-especialidades" className="mb-1.5 text-xs font-semibold">
              Especialidades
            </Label>
            <Input id="barbeiro-especialidades" placeholder="Degradê · Navalhado" {...register('especialidades')} />
            {errors.especialidades && <p className="mt-1 text-xs text-red-soft">{errors.especialidades.message}</p>}
          </div>

          <div>
            <Label className="mb-1.5 text-xs font-semibold">Dias de trabalho</Label>
            <Controller
              control={control}
              name="diasTrabalho"
              render={({ field }) => (
                <div className="flex gap-1.5">
                  {DIAS_CURTOS.map((label, dia) => {
                    const marcado = field.value.includes(dia)
                    const fechado = diaFechado(dia)
                    // Não dá para adicionar um dia fechado; um dia fechado que já
                    // estava marcado (escala legada) ainda pode ser removido.
                    const bloqueado = fechado && !marcado
                    return (
                      <button
                        key={dia}
                        type="button"
                        aria-pressed={marcado}
                        aria-label={label}
                        disabled={bloqueado}
                        title={fechado ? 'A barbearia não abre neste dia' : undefined}
                        onClick={() =>
                          field.onChange(
                            marcado ? field.value.filter((d) => d !== dia) : [...field.value, dia].sort((a, b) => a - b),
                          )
                        }
                        className={cn(
                          'flex-1 rounded-md border py-1.5 text-[11.5px] font-semibold',
                          marcado
                            ? 'border-gold bg-gold-soft text-ink-gold'
                            : 'border-border text-muted-foreground hover:text-foreground',
                          bloqueado && 'cursor-not-allowed opacity-40 line-through hover:text-muted-foreground',
                        )}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              )}
            />
            {errors.diasTrabalho && <p className="mt-1 text-xs text-red-soft">{errors.diasTrabalho.message}</p>}
            {diasFechadosLabel && (
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                A barbearia não abre {diasFechadosLabel} — esses dias ficam indisponíveis.
              </p>
            )}
          </div>

          <div>
            <Label className="mb-1.5 text-xs font-semibold">Faixa de horário</Label>
            <div className="flex items-center gap-1.5 text-[13px]">
              <Controller
                control={control}
                name="inicioMin"
                render={({ field }) => (
                  <select
                    aria-label="Início do expediente"
                    value={field.value}
                    onChange={(e) => field.onChange(Number(e.target.value))}
                    className="rounded-md border border-border bg-surface-3 px-2 py-1.5 outline-none focus:border-gold"
                  >
                    {OPCOES_HORA.map((m) => (
                      <option key={m} value={m}>
                        {formatarMinutos(m)}
                      </option>
                    ))}
                  </select>
                )}
              />
              <span className="text-muted-2">—</span>
              <Controller
                control={control}
                name="fimMin"
                render={({ field }) => (
                  <select
                    aria-label="Fim do expediente"
                    value={field.value}
                    onChange={(e) => field.onChange(Number(e.target.value))}
                    className="rounded-md border border-border bg-surface-3 px-2 py-1.5 outline-none focus:border-gold"
                  >
                    {OPCOES_HORA.map((m) => (
                      <option key={m} value={m}>
                        {formatarMinutos(m)}
                      </option>
                    ))}
                  </select>
                )}
              />
              <span className="ml-1 truncate text-[11.5px] text-muted-foreground">
                {rotuloEscala(diasTrabalho, inicioMin, fimMin)}
              </span>
            </div>
            {errors.fimMin && <p className="mt-1 text-xs text-red-soft">{errors.fimMin.message}</p>}
          </div>

          <div>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="tem-intervalo" className="text-xs font-semibold">
                Intervalo (almoço)
              </Label>
              <Controller
                control={control}
                name="temIntervalo"
                render={({ field }) => <Switch id="tem-intervalo" checked={field.value} onCheckedChange={field.onChange} />}
              />
            </div>
            {temIntervalo && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[13px]">
                <Controller
                  control={control}
                  name="intervaloInicioMin"
                  render={({ field }) => (
                    <select
                      aria-label="Início do intervalo"
                      value={field.value}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                      className="rounded-md border border-border bg-surface-3 px-2 py-1.5 outline-none focus:border-gold"
                    >
                      {OPCOES_HORA.map((m) => (
                        <option key={m} value={m}>
                          {formatarMinutos(m)}
                        </option>
                      ))}
                    </select>
                  )}
                />
                <span className="text-muted-2">—</span>
                <Controller
                  control={control}
                  name="intervaloFimMin"
                  render={({ field }) => (
                    <select
                      aria-label="Fim do intervalo"
                      value={field.value}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                      className="rounded-md border border-border bg-surface-3 px-2 py-1.5 outline-none focus:border-gold"
                    >
                      {OPCOES_HORA.map((m) => (
                        <option key={m} value={m}>
                          {formatarMinutos(m)}
                        </option>
                      ))}
                    </select>
                  )}
                />
                <span className="ml-1 text-[11.5px] text-muted-foreground">sem agendamentos nesse horário</span>
              </div>
            )}
            {errors.intervaloFimMin && <p className="mt-1 text-xs text-red-soft">{errors.intervaloFimMin.message}</p>}
          </div>

          {!editando && podeDarAcesso && (
            <div className="rounded-lg border border-border bg-surface-3 p-3">
              <div className="flex items-center justify-between">
                <div className="pr-3">
                  <div className="text-[13px] font-semibold">Dar acesso ao sistema</div>
                  <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                    Cria o login deste barbeiro e envia um convite por e-mail para ele definir a própria senha.
                  </div>
                </div>
                <Controller
                  control={control}
                  name="darAcesso"
                  render={({ field }) => <Switch aria-label="Dar acesso ao sistema" checked={field.value} onCheckedChange={field.onChange} />}
                />
              </div>
              {darAcesso && (
                <div className="mt-3">
                  <Label htmlFor="barbeiro-email" className="mb-1.5 text-xs font-semibold">
                    E-mail de acesso
                  </Label>
                  <Input id="barbeiro-email" type="email" autoComplete="off" {...register('email')} />
                  {errors.email && <p className="mt-1 text-xs text-red-soft">{errors.email.message}</p>}
                </div>
              )}
            </div>
          )}

          {editando && (
            <div className="flex items-center justify-between rounded-lg border border-border bg-surface-3 p-3">
              <div>
                <div className="text-[13px] font-semibold">Ativo na equipe</div>
                <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                  Desativado, sai da grade da agenda e do site.
                </div>
              </div>
              <Controller
                control={control}
                name="ativo"
                render={({ field }) => <Switch aria-label="Ativo na equipe" checked={field.value} onCheckedChange={field.onChange} />}
              />
            </div>
          )}

          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando} aria-busy={salvando || undefined}>
              {salvando && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {salvando ? (editando ? 'Salvando…' : 'Adicionando…') : editando ? 'Salvar alterações' : 'Adicionar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Foto do profissional no cadastro (lê a versão atual da lista, que a troca de foto atualiza). */
function FotoDoBarbeiro({ barbeiro, iniciais, cor }: { barbeiro: Barbeiro; iniciais: string; cor: string }) {
  const { data: todos } = useBarbeirosTodos()
  const atual = todos?.find((b) => b.id === barbeiro.id) ?? barbeiro
  const foto = useFotoBarbeiro(barbeiro.id)
  return (
    <FotoEditavel
      nome={atual.nome}
      fotoUrl={atual.fotoUrl}
      fotoPropria={atual.fotoPropria}
      iniciais={iniciais}
      className="size-14 border-2 bg-surface-3 text-base font-bold"
      style={{ borderColor: cor, color: cor }}
      onEnviar={(imagem) => foto.enviar.mutateAsync(imagem)}
      onRemover={() => foto.remover.mutateAsync()}
      pendente={foto.enviar.isPending || foto.remover.isPending}
    />
  )
}
