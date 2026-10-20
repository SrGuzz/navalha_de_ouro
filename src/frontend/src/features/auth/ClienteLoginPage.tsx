import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { authIsCurrent, authSnapshot, useAuthStore } from '@/store/auth-store'
import { loginCliente, vincularGoogleCliente } from './api'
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
  const location = useLocation()
  const [params] = useSearchParams()
  const setCliente = useAuthStore((s) => s.setCliente)
  const qc = useQueryClient()

  const [identificador, setIdentificador] = useState('')
  const [senha, setSenha] = useState('')
  // A prova fica apenas nesta montagem: nunca em storage ou no estado da sessão.
  const [codigoVinculo, setCodigoVinculo] = useState<string | null>(() => {
    const provas = new URLSearchParams(location.hash.slice(1)).getAll('vinculo')
    return params.get('erro') === 'google_conflito_conta' && provas.length === 1 && /^[A-Za-z0-9]{48}$/.test(provas[0])
      ? provas[0] : null
  })
  const [erro, setErro] = useState<string | null>(() => codigoVinculo ? null : ERROS_GOOGLE[params.get('erro') ?? ''] ?? null)
  const [enviando, setEnviando] = useState(false)
  const ativo = useRef(false)

  useEffect(() => {
    ativo.current = true
    return () => { ativo.current = false }
  }, [])

  useEffect(() => {
    if (new URLSearchParams(location.hash.slice(1)).has('vinculo')) {
      navigate({ pathname: location.pathname, search: location.search, hash: '' }, { replace: true })
    }
  }, [location.hash, location.pathname, location.search, navigate])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      const snapshot = authSnapshot('cliente')
      const { token, cliente } = codigoVinculo
        ? await vincularGoogleCliente(codigoVinculo, identificador.trim(), senha)
        : await loginCliente(identificador.trim(), senha)
      if (!ativo.current) return
      if (!authIsCurrent(snapshot)) throw new Error('A sessão mudou. Entre novamente.')
      if (!await setCliente(token, cliente, snapshot, () => ativo.current)) {
        if (ativo.current) throw new Error('A sessão mudou. Entre novamente.')
        return
      }
      const committed = authSnapshot('cliente')
      if (!ativo.current || committed.token !== token || committed.revision !== snapshot.revision + 1 || !authIsCurrent(committed)) return
      // Só a sessão efetivamente instalada pode limpar os dados anteriores.
      qc.clear()
      setCodigoVinculo(null)
      navigate(params.get('redirect') || '/conta', { replace: true })
    } catch (err) {
      if (ativo.current) setErro(err instanceof Error ? err.message : 'Não foi possível entrar.')
    } finally {
      if (ativo.current) setEnviando(false)
    }
  }

  return (
    <AuthLayout arteSubtitulo="Área do cliente">
      <div className="font-display text-[26px] text-ink">Entrar</div>
      <div className="mt-1.5 mb-6 text-muted-foreground">Acesse sua conta para agendar e acompanhar.</div>

      {codigoVinculo && (
        <p className="mb-6 text-sm text-muted-foreground">
          Já existe uma conta com este e-mail. Para vincular o Google a ela, confirme o e-mail ou telefone e a senha dessa conta.
        </p>
      )}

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
        {codigoVinculo && (
          <p className="mt-2 text-xs text-muted-foreground">
            Se não lembra a senha, recupere sua senha e tente entrar com o Google novamente.
          </p>
        )}

        {erro && <p role="alert" className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

        <Button
          type="submit"
          disabled={enviando}
          className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
        >
          {enviando ? 'Entrando…' : codigoVinculo ? 'Confirmar vínculo com Google' : 'Entrar'}
        </Button>

        {codigoVinculo ? (
          <Button
            type="button"
            variant="outline"
            disabled={enviando}
            onClick={() => { setCodigoVinculo(null); setErro(null) }}
            className="mt-3 h-11 w-full"
          >
            Entrar sem vincular
          </Button>
        ) : <GoogleButton />}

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
