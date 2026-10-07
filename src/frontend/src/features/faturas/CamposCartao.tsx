import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { CardInput } from './api'

function formatarNumero(v: string) {
  return v.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ')
}

/**
 * Campos do cartão (número, nome, validade, CVV). Os dados vivem só no estado
 * do formulário de quem usa e vão direto ao servidor; nunca são guardados aqui.
 */
export function CamposCartao({
  prefixo,
  valor,
  onChange,
  erros,
  mostrarErros,
  desabilitado,
}: {
  prefixo: string
  valor: CardInput
  onChange: (c: CardInput) => void
  erros: Partial<Record<keyof CardInput, string>>
  mostrarErros: boolean
  desabilitado?: boolean
}) {
  const erro = (campo: keyof CardInput) =>
    mostrarErros && erros[campo] ? (
      <p id={`${prefixo}-${campo}-erro`} className="mt-1 text-[12px] text-red-soft">
        {erros[campo]}
      </p>
    ) : null
  const aria = (campo: keyof CardInput) => ({
    id: `${prefixo}-${campo}`,
    'aria-invalid': (mostrarErros && !!erros[campo]) || undefined,
    'aria-describedby': mostrarErros && erros[campo] ? `${prefixo}-${campo}-erro` : undefined,
    disabled: desabilitado,
  })
  const set = (campo: keyof CardInput, v: string) => onChange({ ...valor, [campo]: v })

  return (
    <div className="grid gap-3">
      <div>
        <Label htmlFor={`${prefixo}-number`} className="mb-1.5 text-xs font-semibold">Número do cartão</Label>
        <Input inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" maxLength={23} value={valor.number}
          onChange={(e) => set('number', formatarNumero(e.target.value))} {...aria('number')} />
        {erro('number')}
      </div>
      <div>
        <Label htmlFor={`${prefixo}-holderName`} className="mb-1.5 text-xs font-semibold">Nome impresso no cartão</Label>
        <Input autoComplete="cc-name" className="uppercase" value={valor.holderName}
          onChange={(e) => set('holderName', e.target.value.toUpperCase())} {...aria('holderName')} />
        {erro('holderName')}
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <Label htmlFor={`${prefixo}-expiryMonth`} className="mb-1.5 text-xs font-semibold">Mês</Label>
          <Input inputMode="numeric" autoComplete="cc-exp-month" placeholder="MM" maxLength={2} value={valor.expiryMonth}
            onChange={(e) => set('expiryMonth', e.target.value.replace(/\D/g, ''))} {...aria('expiryMonth')} />
          {erro('expiryMonth')}
        </div>
        <div>
          <Label htmlFor={`${prefixo}-expiryYear`} className="mb-1.5 text-xs font-semibold">Ano</Label>
          <Input inputMode="numeric" autoComplete="cc-exp-year" placeholder="AAAA" maxLength={4} value={valor.expiryYear}
            onChange={(e) => set('expiryYear', e.target.value.replace(/\D/g, ''))} {...aria('expiryYear')} />
          {erro('expiryYear')}
        </div>
        <div>
          <Label htmlFor={`${prefixo}-ccv`} className="mb-1.5 text-xs font-semibold">CVV</Label>
          <Input inputMode="numeric" autoComplete="cc-csc" type="password" maxLength={4} value={valor.ccv}
            onChange={(e) => set('ccv', e.target.value.replace(/\D/g, ''))} {...aria('ccv')} />
          {erro('ccv')}
        </div>
      </div>
    </div>
  )
}
