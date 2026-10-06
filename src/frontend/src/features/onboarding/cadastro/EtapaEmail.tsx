import { MailCheck } from 'lucide-react'
import { sendEmailCode, verifyEmailCode } from '../api'
import { mensagemGeral } from './validacao'
import { VerificacaoCodigo, type VerificacaoCodigoProps } from './VerificacaoCodigo'

type Comuns = Pick<
  VerificacaoCodigoProps,
  'verificado' | 'onVerificado' | 'erroExterno' | 'tremor' | 'onOcupado' | 'enviadoEm' | 'onEnviado'
>

interface EtapaEmailProps extends Comuns {
  email: string
  onAlterarEmail: () => void
}

/** Confirmação do e-mail do dono por código (o mesmo e-mail usado para entrar no painel). */
export function EtapaEmail({ email, onAlterarEmail, ...comuns }: EtapaEmailProps) {
  return (
    <VerificacaoCodigo
      {...comuns}
      tipo="email"
      icone={<MailCheck className="size-5" />}
      rotulo="Vamos confirmar o e-mail"
      destino={email}
      canal="e-mail"
      pronto
      enviar={() => sendEmailCode(email)}
      confirmar={(codigo) => verifyEmailCode(email, codigo)}
      traduzirErro={mensagemGeral}
      onAlterar={onAlterarEmail}
      tituloVerificado="E-mail confirmado"
      dicaCodigo="Não achou? Confira a caixa de spam ou promoções."
    />
  )
}
