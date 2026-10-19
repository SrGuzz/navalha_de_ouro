import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { authSnapshot, useAuthStore } from '@/store/auth-store'
import { loginCliente } from './api'
import { GoogleButton } from './GoogleButton'
import { AuthLayout } from './AuthLayout'

const ERROS_GOOGLE: Record<string, string> = {
  google: 'Não foi possível entrar com o Google. Tente novamente.',
  google_indisponivel: 'Login com Google ainda não está configurado.',
  google_conflito_conta: 'Não foi possível associar esta conta Google. Entre com e-mail ou telefone e senha, ou fale com a barbearia.',
  limite_clientes: 'Esta barbearia não está aceitando novos cadastros pelo app no momento. Fale diretamente com ela.',
}

export function ClienteLoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const setCliente = useAuthStore((s) => s.setCliente)
  const qc = useQueryClient()

  const [identificador, setIdentificador] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(ERROS_GOOGLE[params.get('erro') ?? ''] ?? null)
  const [enviando, setEnviando] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      const snapshot = authSnapshot('cliente')
      const { token, cliente } = await loginCliente(identificador.trim(), senha)
      // Sessão que entra começa com cache limpo — nenhum dado de sessão/tenant
      // anterior pode aparecer (nem durante o loading). Keys não são tenant-scoped.
      qc.clear()
      if (!await setCliente(token, cliente, snapshot)) throw new Error('A sessão mudou. Entre novamente.')
      navigate(params.get('redirect') || '/conta', { replace: true })
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível entrar.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <AuthLayout arteSubtitulo="Área do cliente">
      <div className="font-display text-[26px] text-ink">Entrar</div>
      <div className="mt-1.5 mb-6 text-muted-foreground">Acesse sua conta para agendar e acompanhar.</div>

      <form onSubmit={handleSubmit}>
        <Label htmlFor="identificador" className="mb-1.5 text-xs font-semibold text-foreground/80">
          E-mail ou telefone
        </Label>
        <Input
          id="identificador"
          value={identificador}
          onChange={(e) => setIdentificador(e.target.value)}
          placeholder="seu@email.com ou (11) 90000-0000"
          autoComplete="username"
          className="h-11"
        />

        <Label htmlFor="senha" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
          Senha
        </Label>
        <PasswordInput
          id="senha"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          autoComplete="current-password"
          className="h-11"
        />

        <div className="mt-2 text-right">
          <Link to="/recuperar-senha" className="text-[12px] font-semibold text-gold hover:underline">
            Esqueci minha senha
          </Link>
        </div>

        {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

        <Button
          type="submit"
          disabled={enviando}
          className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
        >
          {enviando ? 'Entrando…' : 'Entrar'}
        </Button>

        <GoogleButton />

        <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
          Não tem conta?{' '}
          <Link to="/cadastrar" className="font-semibold text-gold">
            Criar conta
          </Link>
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => navigate('/')}
          className="mt-3 h-11 w-full hover:border-gold hover:text-gold"
        >
          Voltar ao site
        </Button>
      </form>
    </AuthLayout>
  )
}
