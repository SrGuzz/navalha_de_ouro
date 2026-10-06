import { MessageSquareText, Smartphone } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  mascararTelefone,
  mensagemErroFirebase,
  PHONE_CARRIERS,
  type PhoneCarrier,
  type PhoneVerificationConfig,
  type PhoneVerifier,
} from '@/lib/phoneVerification'
import { mensagemGeral } from './validacao'
import { VerificacaoCodigo, type VerificacaoCodigoProps } from './VerificacaoCodigo'

export const RECAPTCHA_CONTAINER_ID = 'onboarding-recaptcha'

type Comuns = Pick<
  VerificacaoCodigoProps,
  'verificado' | 'onVerificado' | 'erroExterno' | 'tremor' | 'onOcupado' | 'enviadoEm' | 'onEnviado'
>

interface EtapaTelefoneProps extends Comuns {
  telefone: string
  config: PhoneVerificationConfig | undefined
  verifier: PhoneVerifier | null
  canal: string
  operadora: PhoneCarrier
  onOperadora: (valor: PhoneCarrier) => void
  onAlterarNumero: () => void
}

/** Verificação do telefone pelo provider ativo (WhatsApp pelo backend ou SMS do Firebase). */
export function EtapaTelefone({ telefone, config, verifier, canal, operadora, onOperadora, onAlterarNumero, ...comuns }: EtapaTelefoneProps) {
  const firebase = config?.provider === 'firebase'

  return (
    <div className="space-y-5">
      <VerificacaoCodigo
        {...comuns}
        tipo="telefone"
        icone={config?.channel === 'whatsapp' ? <MessageSquareText className="size-5" /> : <Smartphone className="size-5" />}
        rotulo="Vamos confirmar o número"
        destino={mascararTelefone(telefone)}
        canal={canal}
        pronto={!!verifier}
        enviar={() => verifier!.enviar(telefone)}
        confirmar={(codigo) => verifier!.confirmar(telefone, codigo)}
        traduzirErro={(e, padrao) => (firebase ? mensagemErroFirebase(e, padrao) : mensagemGeral(e, padrao))}
        onAlterar={onAlterarNumero}
        tituloVerificado="Telefone verificado"
        antesDoEnvio={
          firebase && (
            <div>
              <Label className="mb-1.5 text-[12.5px] text-foreground/90">Operadora (opcional)</Label>
              <Select value={operadora} onValueChange={(v) => onOperadora(v as PhoneCarrier)}>
                <SelectTrigger className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PHONE_CARRIERS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-[11.5px] text-muted-2">
                Ajuda a investigar falhas de entrega; não guardamos o número completo.
              </p>
            </div>
          )
        }
      />
      {/* Âncora do reCAPTCHA invisível do Firebase (no-op nos demais providers). */}
      <div id={RECAPTCHA_CONTAINER_ID} />
    </div>
  )
}
