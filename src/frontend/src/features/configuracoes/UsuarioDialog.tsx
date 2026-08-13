import { useEffect, useMemo } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useBarbeiros } from '@/features/catalogo/api'
import { ROLE_INFO } from '@/store/session-store'
import { useCreateUsuario, useUpdateUsuario, useUsuarios } from './api'
import { PERFIS_STAFF } from './data'
import type { Usuario } from '@/types/domain'

const SENHA_MIN = 8

// O schema depende do modo: senha é obrigatória ao criar e opcional ao editar
// (em branco = manter a atual).
function criarSchema(editando: boolean) {
  return z
    .object({
      nome: z.string().trim().min(3, 'Informe o nome completo'),
      email: z.string().trim().email('E-mail inválido'),
      perfil: z.enum(PERFIS_STAFF),
      barbeiroId: z.string().optional(),
      senha: z.string().optional(),
    })
    .superRefine((valores, ctx) => {
      const senha = valores.senha?.trim() ?? ''

      if (!editando && senha.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['senha'], message: 'Defina uma senha de acesso' })
      } else if (senha.length > 0 && senha.length < SENHA_MIN) {
        ctx.addIssue({
          code: 'custom',
          path: ['senha'],
          message: `A senha deve ter ao menos ${SENHA_MIN} caracteres`,
        })
      }

      if (valores.perfil === 'barbeiro' && !valores.barbeiroId) {
        ctx.addIssue({ code: 'custom', path: ['barbeiroId'], message: 'Selecione o barbeiro vinculado' })
      }
    })
}

type FormValues = z.input<ReturnType<typeof criarSchema>>

export function UsuarioDialog({
  open,
  onOpenChange,
  usuario,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  /** null = criar; preenchido = editar. */
  usuario: Usuario | null
}) {
  const editando = !!usuario
  const criar = useCreateUsuario()
  const atualizar = useUpdateUsuario()
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: usuarios = [] } = useUsuarios()

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(criarSchema(editando)),
    defaultValues: { nome: '', email: '', perfil: 'recepcao', barbeiroId: '', senha: '' },
  })

  // Reabrir o diálogo em outro usuário precisa recarregar o formulário — o
  // react-hook-form guarda os valores da montagem anterior.
  useEffect(() => {
    if (!open) return
    reset({
      nome: usuario?.nome ?? '',
      email: usuario?.email ?? '',
      perfil: (usuario?.perfil as FormValues['perfil']) ?? 'recepcao',
      barbeiroId: usuario?.barbeiroId ?? '',
      senha: '',
    })
  }, [open, usuario, reset])

  const perfil = watch('perfil')

  // Uma agenda por login: esconde barbeiros já vinculados a outro usuário (o
  // backend também recusa, mas aqui a opção nem chega a aparecer).
  const barbeirosDisponiveis = useMemo(() => {
    const ocupados = new Set(
      usuarios.filter((u) => u.id !== usuario?.id && u.barbeiroId).map((u) => u.barbeiroId),
    )
    return barbeiros.filter((b) => !ocupados.has(b.id))
  }, [barbeiros, usuarios, usuario?.id])

  function onSubmit(values: FormValues) {
    const senha = values.senha?.trim()
    const payload = {
      nome: values.nome,
      email: values.email,
      perfil: values.perfil,
      barbeiroId: values.perfil === 'barbeiro' ? values.barbeiroId : null,
      senha: senha ? senha : null,
    }

    const aoConcluir = {
      onSuccess: () => {
        toast.success(editando ? `${values.nome} atualizado` : `${values.nome} cadastrado com acesso ao painel`)
        onOpenChange(false)
      },
      // O handler global de mutação já mostra a mensagem do backend
      // (ex.: e-mail duplicado, último dono) — aqui só mantemos o diálogo
      // aberto para o usuário corrigir sem reescrever tudo.
      onError: () => {},
    }

    if (editando && usuario) atualizar.mutate({ id: usuario.id, patch: payload }, aoConcluir)
    else criar.mutate(payload, aoConcluir)
  }

  const salvando = criar.isPending || atualizar.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-110">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{editando ? 'Editar usuário' : 'Novo usuário'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div>
            <Label htmlFor="usuario-nome" className="mb-1.5 text-xs font-semibold">
              Nome completo
            </Label>
            <Input id="usuario-nome" {...register('nome')} />
            {errors.nome && <p className="mt-1 text-xs text-red-soft">{errors.nome.message}</p>}
          </div>

          <div>
            <Label htmlFor="usuario-email" className="mb-1.5 text-xs font-semibold">
              E-mail de acesso
            </Label>
            <Input id="usuario-email" type="email" {...register('email')} />
            {errors.email && <p className="mt-1 text-xs text-red-soft">{errors.email.message}</p>}
          </div>

          <div>
            <Label className="mb-1.5 text-xs font-semibold">Perfil de acesso</Label>
            <Controller
              control={control}
              name="perfil"
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {PERFIS_STAFF.map((p) => (
                      <SelectItem key={p} value={p}>
                        {ROLE_INFO[p].label} — {ROLE_INFO[p].desc}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.perfil && <p className="mt-1 text-xs text-red-soft">{errors.perfil.message}</p>}
          </div>

          {perfil === 'barbeiro' && (
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Barbeiro vinculado</Label>
              <Controller
                control={control}
                name="barbeiroId"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value || undefined}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Selecione o barbeiro" />
                    </SelectTrigger>
                    <SelectContent>
                      {barbeirosDisponiveis.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                Define de qual agenda este login enxerga os atendimentos.
              </p>
              {errors.barbeiroId && <p className="mt-1 text-xs text-red-soft">{errors.barbeiroId.message}</p>}
            </div>
          )}

          <div>
            <Label htmlFor="usuario-senha" className="mb-1.5 text-xs font-semibold">
              {editando ? 'Nova senha (opcional)' : 'Senha de acesso'}
            </Label>
            <Input
              id="usuario-senha"
              type="password"
              autoComplete="new-password"
              placeholder={editando ? 'Deixe em branco para manter a atual' : `Mínimo de ${SENHA_MIN} caracteres`}
              {...register('senha')}
            />
            {errors.senha && <p className="mt-1 text-xs text-red-soft">{errors.senha.message}</p>}
          </div>

          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {editando ? 'Salvar alterações' : 'Cadastrar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
