import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, CircleAlert, Loader2, Mail } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { fetchProvisioningStatus } from './api'

export function ProvisioningPage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const { data, isError } = useQuery({
    queryKey: ['onboarding', 'provisioning', token],
    queryFn: () => fetchProvisioningStatus(token),
    enabled: token.length === 64,
    refetchInterval: (query) => query.state.data?.ready || query.state.data?.failed ? false : 5000,
    retry: 3,
  })

  const invalid = token.length !== 64 || isError

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-1 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-surface-2 p-7 text-center shadow-xl">
        <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-full bg-gold/10 text-gold">
          {data?.ready ? <CheckCircle2 className="size-7" /> : data?.failed || invalid ? <CircleAlert className="size-7" /> : <Loader2 className="size-7 animate-spin" />}
        </div>

        <h1 className="font-display text-2xl text-ink">
          {data?.ready ? 'Sua barbearia está pronta' : data?.failed ? 'Precisamos revisar a ativação' : invalid ? 'Acompanhamento inválido' : 'Preparando sua barbearia'}
        </h1>

        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {data?.ready
            ? `${data.tenant.nome} já está disponível com conexão segura.`
            : data?.failed
              ? 'A equipe foi avisada. Seus dados estão salvos e o processamento pode ser retomado sem refazer o cadastro.'
              : invalid
                ? 'O endereço de acompanhamento está incompleto ou expirou.'
                : 'Estamos configurando domínio, DNS e certificado HTTPS. Você pode fechar esta página.'}
        </p>

        {!invalid && !data?.failed && !data?.ready && (
          <div className="mt-6 rounded-xl border border-border bg-surface-1 p-4 text-left">
            <div className="text-xs tracking-wide text-muted-2 uppercase">Status atual</div>
            <div className="mt-1 font-medium text-ink">{data?.statusLabel ?? 'Aguardando processamento'}</div>
          </div>
        )}

        {!invalid && (
          <div className="mt-5 flex items-start gap-3 rounded-xl bg-gold/5 p-4 text-left text-sm text-muted-foreground">
            <Mail className="mt-0.5 size-5 shrink-0 text-gold" />
            <span>Enviaremos um e-mail assim que o acesso estiver liberado. A senha será a mesma definida no cadastro.</span>
          </div>
        )}

        {data?.ready && data.loginUrl && (
          <Button className="mt-6 w-full" asChild>
            <a href={data.loginUrl}>Acessar painel administrativo</a>
          </Button>
        )}
      </div>
    </div>
  )
}
