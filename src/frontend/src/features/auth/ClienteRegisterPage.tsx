import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { useAuthStore } from '@/store/auth-store'
import { cpfDigitos, cpfValido, formatarCpf } from '@/lib/cpf'
import { formatarTelefone, PHONE_MAX_LENGTH, telefoneValido } from '@/lib/phone'
import { registrarCliente } from './api'
import { GoogleButton } from './GoogleButton'

export function ClienteRegisterPage() {
  const navigate = useNavigate()
  const setCliente = useAuthStore((s) => s.setCliente)
  const qc = useQueryClient()

  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [telefone, setTelefone] = useState('')
  const [cpf, setCpf] = useState('')
  const [senha, setSenha] = useState('')
  const [confirmarSenha, setConfirmarSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)

    if (!telefoneValido(telefone)) {
      setErro('Telefone inválido. Informe um DDD e número válidos.')
      return
    }
    if (!cpfValido(cpf)) {
      setErro('CPF inválido. Confira os números.')
      return
    }
    if (senha.length < 8) {
      setErro('A senha deve ter ao menos 8 caracteres.')
      return
    }
    if (senha !== confirmarSenha) {
      setErro('As senhas não coincidem.')
      return
    }

    setEnviando(true)
    try {
      const { token, cliente } = await registrarCliente({
        nome: nome.trim(),
        email: email.trim(),
        telefone: telefone.trim(),
        cpf: cpfDigitos(cpf),
        password: senha,
      })
      // Sessão que entra começa com cache limpo (keys não são tenant-scoped).
      qc.clear()
      setCliente(token, cliente)
      navigate('/conta', { replace: true })
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível criar a conta.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="flex min-h-screen justify-center bg-[#0b0b0b]">
      <div className="flex min-h-screen w-full max-w-[430px] flex-col justify-center border-r border-l border-[#222] bg-[#121212] px-6 py-8">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="mb-6 text-center"
        >
          <div className="mx-auto mb-3.5 flex size-16 items-center justify-center rounded-full border-[1.5px] border-gold font-display text-2xl text-gold">
            N
          </div>
          <div className="font-display text-xl tracking-wide text-ink">Criar conta</div>
          <div className="mt-1 text-xs text-muted-foreground">Agende e acompanhe tudo pelo app</div>
        </motion.div>

        <motion.form
          onSubmit={handleSubmit}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
        >
          <Label htmlFor="nome" className="mb-1.5 text-xs font-semibold text-foreground/80">
            Nome
          </Label>
          <Input id="nome" value={nome} onChange={(e) => setNome(e.target.value)} className="h-11" />

          <Label htmlFor="email" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
            E-mail
          </Label>
          <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="h-11" />

          <Label htmlFor="telefone" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
            Telefone
          </Label>
          <Input
            id="telefone"
            value={telefone}
            onChange={(e) => setTelefone(formatarTelefone(e.target.value))}
            placeholder="(11) 90000-0000"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={PHONE_MAX_LENGTH}
            className="h-11"
          />

          <Label htmlFor="cpf" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
            CPF
          </Label>
          <Input
            id="cpf"
            value={cpf}
            onChange={(e) => setCpf(formatarCpf(e.target.value))}
            placeholder="000.000.000-00"
            inputMode="numeric"
            autoComplete="off"
            className="h-11"
          />
          <p className="mt-1 text-[11px] text-muted-foreground">Necessário para pagamentos via PIX.</p>

          <Label htmlFor="senha" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
            Senha
          </Label>
          <PasswordInput
            id="senha"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            autoComplete="new-password"
            placeholder="Ao menos 8 caracteres"
            className="h-11"
          />

          <Label htmlFor="confirmar-senha" className="mt-4 mb-1.5 text-xs font-semibold text-foreground/80">
            Confirmar senha
          </Label>
          <PasswordInput
            id="confirmar-senha"
            value={confirmarSenha}
            onChange={(e) => setConfirmarSenha(e.target.value)}
            autoComplete="new-password"
            placeholder="Repita a senha"
            className="h-11"
          />

          {erro && <p className="mt-3 text-[12.5px] text-red-soft">{erro}</p>}

          <Button
            type="submit"
            disabled={enviando}
            className="mt-5.5 h-11.5 w-full bg-gold text-primary-foreground hover:bg-gold-hover"
          >
            {enviando ? 'Criando conta…' : 'Criar conta'}
          </Button>

          <GoogleButton />

          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">
            Já tem conta?{' '}
            <Link to="/login" className="font-semibold text-gold">
              Entrar
            </Link>
          </p>
        </motion.form>
      </div>
    </div>
  )
}
