import { useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Loader2, ShieldCheck } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError, mensagemErro } from '@/lib/http'
import { documentoValido, formatarCep, formatarDocumento, somenteDigitos } from '@/lib/documento'
import { formatarTelefone, PHONE_MAX_LENGTH } from '@/lib/phone'
import { useUpdateBillingProfile, type BillingProfile, type BillingProfileInput } from './api'

const schema = z.object({
  name: z.string().trim().min(3, 'Informe o nome completo ou a razão social.').max(120),
  email: z.string().trim().email('E-mail inválido.'),
  cpfCnpj: z.string().refine((v) => documentoValido(v), 'CPF ou CNPJ inválido. Confira os números.'),
  postalCode: z.string().refine((v) => somenteDigitos(v).length === 8, 'CEP inválido.'),
  addressNumber: z.string().trim().min(1, 'Informe o número.').max(20),
  phone: z.string().refine((v) => [10, 11].includes(somenteDigitos(v).length), 'Telefone inválido.'),
})

type Form = z.infer<typeof schema>
const CAMPOS: (keyof Form)[] = ['name', 'email', 'cpfCnpj', 'postalCode', 'addressNumber', 'phone']

/**
 * Responsável pela cobrança da mensalidade (exigido pelo provedor para emitir
 * PIX/boleto e cobrar no cartão). O documento salvo nunca volta do servidor —
 * só mascarado —, por isso é sempre digitado de novo ao editar.
 */
export function DadosCobrancaDialog({
  open,
  onOpenChange,
  perfil,
  onSalvo,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  perfil: BillingProfile | undefined
  onSalvo?: () => void
}) {
  const salvar = useUpdateBillingProfile()
  const enviando = useRef(false)
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors },
  } = useForm<Form>({ resolver: zodResolver(schema), mode: 'onTouched' })

  useEffect(() => {
    if (!open) return
    reset({
      name: perfil?.name ?? '',
      email: perfil?.email ?? '',
      cpfCnpj: '',
      postalCode: formatarCep(perfil?.postalCode ?? ''),
      addressNumber: perfil?.addressNumber ?? '',
      phone: formatarTelefone(perfil?.phone ?? ''),
    })
  }, [open, perfil, reset])

  function onSubmit(valores: Form) {
    if (enviando.current) return // Enter repetido / clique duplo
    enviando.current = true
    const payload: BillingProfileInput = {
      ...valores,
      cpfCnpj: somenteDigitos(valores.cpfCnpj),
      postalCode: somenteDigitos(valores.postalCode),
    }
    salvar.mutate(payload, {
      onSuccess: () => {
        toast.success('Dados de cobrança salvos.')
        onOpenChange(false)
        onSalvo?.()
      },
      onError: (e) => {
        // Mantém o que foi digitado; mostra o erro no próprio campo quando houver.
        if (e instanceof ApiError && e.errors) {
          for (const campo of CAMPOS) {
            const msg = e.errors[campo]?.[0]
            if (msg) setError(campo, { message: msg }, { shouldFocus: true })
          }
          if (CAMPOS.some((c) => e.errors?.[c])) return
        }
        toast.error(mensagemErro(e))
      },
      onSettled: () => {
        enviando.current = false
      },
    })
  }

  const pendente = salvar.isPending
  const erro = (campo: keyof Form) =>
    errors[campo]?.message ? (
      <p id={`dc-${campo}-erro`} className="mt-1 text-[12px] text-red-soft">
        {errors[campo]?.message}
      </p>
    ) : null
  const aria = (campo: keyof Form) => ({
    id: `dc-${campo}`,
    'aria-invalid': !!errors[campo] || undefined,
    'aria-describedby': errors[campo] ? `dc-${campo}-erro` : undefined,
  })

  return (
    <Dialog open={open} onOpenChange={(v) => !pendente && onOpenChange(v)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Dados de cobrança</DialogTitle>
          <DialogDescription>
            Responsável pela mensalidade da plataforma. Usamos estes dados só para emitir as cobranças.
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5" aria-busy={pendente || undefined}>
          <div>
            <Label htmlFor="dc-name" className="mb-1.5 text-xs font-semibold">Nome ou razão social</Label>
            <Input autoComplete="name" {...aria('name')} {...register('name')} />
            {erro('name')}
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <Label htmlFor="dc-email" className="mb-1.5 text-xs font-semibold">E-mail para cobrança</Label>
              <Input type="email" autoComplete="email" {...aria('email')} {...register('email')} />
              {erro('email')}
            </div>
            <div>
              <Label htmlFor="dc-cpfCnpj" className="mb-1.5 text-xs font-semibold">CPF ou CNPJ</Label>
              <Input
                inputMode="numeric"
                autoComplete="off"
                placeholder={perfil?.document ? `Atual: ${perfil.document}` : '000.000.000-00'}
                maxLength={18}
                {...aria('cpfCnpj')}
                {...register('cpfCnpj', { onChange: (e) => setValue('cpfCnpj', formatarDocumento(e.target.value)) })}
              />
              {erro('cpfCnpj')}
            </div>
          </div>
          <div className="grid grid-cols-[1fr_7rem] gap-3.5">
            <div>
              <Label htmlFor="dc-postalCode" className="mb-1.5 text-xs font-semibold">CEP</Label>
              <Input
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={9}
                {...aria('postalCode')}
                {...register('postalCode', { onChange: (e) => setValue('postalCode', formatarCep(e.target.value)) })}
              />
              {erro('postalCode')}
            </div>
            <div>
              <Label htmlFor="dc-addressNumber" className="mb-1.5 text-xs font-semibold">Número</Label>
              <Input autoComplete="address-line2" {...aria('addressNumber')} {...register('addressNumber')} />
              {erro('addressNumber')}
            </div>
          </div>
          <div>
            <Label htmlFor="dc-phone" className="mb-1.5 text-xs font-semibold">Telefone</Label>
            <Input
              inputMode="tel"
              autoComplete="tel-national"
              maxLength={PHONE_MAX_LENGTH}
              {...aria('phone')}
              {...register('phone', { onChange: (e) => setValue('phone', formatarTelefone(e.target.value)) })}
            />
            {erro('phone')}
          </div>

          <p className="flex items-start gap-2 text-[12px] text-muted-foreground">
            <ShieldCheck className="mt-px size-3.5 flex-none text-green" />
            O documento fica cifrado e só aparece mascarado no painel.
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pendente}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pendente} aria-busy={pendente || undefined} className="bg-gold text-primary-foreground hover:bg-gold-hover">
              {pendente && <Loader2 className="size-4 animate-spin" />}
              {pendente ? 'Salvando…' : 'Salvar dados'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
