import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { telefoneValido } from '@/lib/phone'
import {
  criarPhoneVerifier,
  mascararTelefone,
  PHONE_CARRIERS,
  rotuloCanal,
  type PhoneCarrier,
} from '@/lib/phoneVerification'
import {
  fetchPhoneVerificationConfig,
  reportPhoneVerificationDiagnostic,
  sendPhoneVerificationCode,
  verifyPhoneVerificationCode,
} from './api'

interface PhoneVerificationPanelProps {
  phone: string
  verified: boolean
  onVerified: (verificationToken: string) => void
  recaptchaContainerId: string
}

/** Fluxo reutilizável de posse do telefone para cadastro e perfil pós-Google. */
export function PhoneVerificationPanel({
  phone,
  verified,
  onVerified,
  recaptchaContainerId,
}: PhoneVerificationPanelProps) {
  const [codeSent, setCodeSent] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [phoneCarrier, setPhoneCarrier] = useState<PhoneCarrier>('nao_informada')

  const { data: config, isError } = useQuery({
    queryKey: ['phone-verification', 'config'],
    queryFn: fetchPhoneVerificationConfig,
  })

  const verifier = useMemo(
    () => config
      ? criarPhoneVerifier(
          config,
          { send: sendPhoneVerificationCode, verify: verifyPhoneVerificationCode, diagnostic: reportPhoneVerificationDiagnostic },
          { recaptchaContainerId, carrier: phoneCarrier },
        )
      : null,
    [config, recaptchaContainerId, phoneCarrier],
  )
  const channel = config ? rotuloCanal(config.channel) : 'SMS'

  async function sendCode() {
    setError(null)
    if (!telefoneValido(phone)) {
      setError('Informe um telefone válido antes de solicitar o código.')
      return
    }
    if (!verifier) return

    setBusy('send')
    try {
      await verifier.enviar(phone)
      setCodeSent(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar o código.')
    } finally {
      setBusy(null)
    }
  }

  async function verifyCode() {
    setError(null)
    if (!verifier || !code.trim()) {
      setError('Informe o código recebido.')
      return
    }

    setBusy('verify')
    try {
      const result = await verifier.confirmar(phone, code.trim())
      if (!result.verified) {
        setError('Código inválido. Verifique e tente novamente.')
        return
      }
      onVerified(result.verificationToken)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido ou expirado.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="rounded-xl border border-border bg-surface-3/60 p-3">
      {verified ? (
        <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-400">
          <Check className="size-4" /> Telefone verificado
        </p>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {codeSent
              ? <>Enviamos um código por {channel} para <b className="text-foreground">{mascararTelefone(phone)}</b>.</>
              : 'Confirme que este telefone pertence a você antes de continuar.'}
          </p>

          {config?.provider === 'firebase' && (
            <div className="mt-2.5">
              <Label className="mb-1 text-xs">Operadora (opcional)</Label>
              <Select value={phoneCarrier} onValueChange={(value) => setPhoneCarrier(value as PhoneCarrier)} disabled={codeSent}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PHONE_CARRIERS.map((carrier) => (
                    <SelectItem key={carrier.value} value={carrier.value}>{carrier.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {!codeSent ? (
            <Button
              type="button"
              className="mt-2.5 w-full"
              onClick={sendCode}
              disabled={!verifier || busy !== null || !telefoneValido(phone)}
            >
              {busy === 'send' ? <Loader2 className="size-4 animate-spin" /> : `Enviar código por ${channel}`}
            </Button>
          ) : (
            <div className="mt-2.5 space-y-2">
              <div>
                <Label htmlFor={`${recaptchaContainerId}-code`} className="mb-1 text-xs">Código recebido</Label>
                <Input
                  id={`${recaptchaContainerId}-code`}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="000000"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                />
              </div>
              <div className="flex gap-2">
                <Button type="button" className="flex-1" onClick={verifyCode} disabled={busy !== null}>
                  {busy === 'verify' ? <Loader2 className="size-4 animate-spin" /> : 'Verificar telefone'}
                </Button>
                <Button type="button" variant="outline" onClick={sendCode} disabled={busy !== null}>
                  Reenviar
                </Button>
              </div>
            </div>
          )}

          {isError && <p className="mt-2 text-xs text-red-soft">Serviço de verificação indisponível.</p>}
          {error && <p className="mt-2 text-xs text-red-soft">{error}</p>}
        </>
      )}
      {/* Âncora do reCAPTCHA invisível do Firebase. */}
      <div id={recaptchaContainerId} />
    </div>
  )
}
