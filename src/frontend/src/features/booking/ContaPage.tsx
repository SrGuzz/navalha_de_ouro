import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CreditCard, ChevronRight, ReceiptText, Star } from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useCliente, useFotoCliente } from '@/features/clientes/api'
import { useAssinantes } from '@/features/assinaturas/api'
import { useAvaliacoesDoCliente, useCreateAvaliacao } from '@/features/avaliacoes/api'
import { useAgendamentosDoCliente } from '@/features/agenda/api'
import { useBarbeiros } from '@/features/catalogo/api'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { formatBRL, initials } from '@/lib/format'
import { cpfDigitos, cpfValido, formatarCpf } from '@/lib/cpf'
import { formatarTelefone, PHONE_MAX_LENGTH, telefoneDigitos, telefoneValido } from '@/lib/phone'
import { useAuthStore } from '@/store/auth-store'
import { useBarbearia } from '@/features/configuracoes/api'
import { fidelidadeDa, mostrarCartao, selosNoCartao } from '@/lib/fidelidade'
import { InstallAppButton } from '@/pwa/InstallAppButton'
import { NotificacoesButton } from '@/pwa/NotificacoesButton'
import { useOnline } from '@/pwa/context'
import { atualizarPerfilCliente, logoutCliente } from '@/features/auth/api'
import { PhoneVerificationPanel } from '@/features/auth/PhoneVerificationPanel'
import { useBookingStore } from './store'
import { FotoEditavel } from '@/components/shared/FotoAvatar'

/** "15 set" a partir de "2026-09-15". */
function dataCurta(iso: string): string {
  return format(new Date(`${iso}T00:00:00`), 'd MMM', { locale: ptBR })
}

/** "Hoje" para a data atual; senão a data curta (ex.: "12 ago"). */
function rotuloData(iso: string, hojeISO: string): string {
  if (iso === hojeISO) return 'Hoje'
  return format(new Date(`${iso}T00:00:00`), 'd MMM', { locale: ptBR })
}

export function ContaPage() {
  const navigate = useNavigate()
  const { data: barbearia } = useBarbearia()
  const fidelidade = fidelidadeDa(barbearia)
  const comCartao = mostrarCartao(barbearia)
  const online = useOnline()
  const [params] = useSearchParams()
  const qc = useQueryClient()
  const clienteId = useAuthStore((s) => s.cliente?.id)
  const clienteToken = useAuthStore((s) => s.clienteToken)
  const setCliente = useAuthStore((s) => s.setCliente)
  const limparCliente = useAuthStore((s) => s.clearCliente)
  const resetBooking = useBookingStore((s) => s.reset)

  const { data: cliente } = useCliente(clienteId)
  const { data: assinantes = [] } = useAssinantes()
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: meusAgendamentos = [] } = useAgendamentosDoCliente(clienteId)
  const { data: avaliacoes = [] } = useAvaliacoesDoCliente(clienteId)
  const criarAvaliacao = useCreateAvaliacao()
  const foto = useFotoCliente(clienteId ?? '')

  const [stars, setStars] = useState(0)
  const [comentario, setComentario] = useState('')

  const hojeISO = format(new Date(), 'yyyy-MM-dd')
  const assinatura = assinantes.find((a) => a.clienteId === clienteId)

  // Avaliação é vinculada ao atendimento: mapeia o que já foi avaliado e escolhe
  // o concluído mais recente ainda sem avaliação.
  const avaliadoPorAgendamento = new Map(avaliacoes.map((av) => [av.agendamentoId, av]))
  const atendimentoParaAvaliar = [...meusAgendamentos]
    .sort((a, b) => b.data.localeCompare(a.data) || b.inicioMin - a.inicioMin)
    .find((a) => a.status === 'concluido' && !avaliadoPorAgendamento.has(a.id))

  // Uso REAL do ciclo, calculado no backend (antes vinha de um texto fixo).
  const uso = useMemo(() => assinatura?.usoCiclo?.itens ?? [], [assinatura])

  // --- Meus dados (edição do cadastro) ---
  const [editandoDados, setEditandoDados] = useState(false)
  const [form, setForm] = useState({ nome: '', email: '', telefone: '', cpf: '', senha: '', senhaAtual: '' })
  const [verificationToken, setVerificationToken] = useState<string | null>(null)

  function abrirEdicao() {
    if (!cliente) return
    setForm({
      nome: cliente.nome,
      email: cliente.email ?? '',
      telefone: cliente.telefone ?? '',
      cpf: cliente.cpf ? formatarCpf(cliente.cpf) : '',
      senha: '',
      senhaAtual: '',
    })
    setVerificationToken(null)
    setEditandoDados(true)
  }

  // Conta via Google começa sem telefone; contas antigas também podem ter um
  // número ainda não confirmado.
  const semTelefone = !!cliente && !cliente.telefone?.trim()
  const telefonePendente = !!cliente && (semTelefone || cliente.telefoneVerificado === false)
  const telefoneMudou = !!cliente
    && telefoneDigitos(form.telefone) !== telefoneDigitos(cliente.telefone ?? '')
  const precisaVerificarTelefone = !!form.telefone.trim()
    && (telefoneMudou || cliente?.telefoneVerificado === false)

  // Ao ser mandado do agendamento para cá (?completar=telefone), abre a edição e
  // avisa — uma única vez.
  const avisouTelefone = useRef(false)
  useEffect(() => {
    if (!avisouTelefone.current && params.get('completar') === 'telefone' && telefonePendente) {
      avisouTelefone.current = true
      abrirEdicao()
      toast.warning('Cadastre e confirme seu telefone para continuar.')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, telefonePendente])

  const salvarDados = useMutation({
    mutationFn: atualizarPerfilCliente,
    onSuccess: (atualizado) => {
      // Reflete a mudança na sessão e recarrega os dados exibidos.
      if (clienteToken) setCliente(clienteToken, atualizado)
      qc.invalidateQueries({ queryKey: ['clientes'] })
      toast.success('Dados atualizados')
      setVerificationToken(null)
      setEditandoDados(false)
    },
  })

  // Trocar a senha de uma conta que já tem senha exige confirmar a atual.
  const precisaSenhaAtual = !!form.senha && !!cliente?.temSenha

  function submeterDados(e: React.FormEvent) {
    e.preventDefault()
    if (precisaSenhaAtual && !form.senhaAtual) {
      toast.error('Informe sua senha atual para trocar a senha.')
      return
    }
    if (form.cpf.trim() && !cpfValido(form.cpf)) {
      toast.error('CPF inválido. Confira os números.')
      return
    }
    if (form.telefone.trim() && !telefoneValido(form.telefone)) {
      toast.error('Telefone inválido. Informe um DDD e número válidos.')
      return
    }
    if (precisaVerificarTelefone && !verificationToken) {
      toast.error('Confirme este telefone antes de salvar.')
      return
    }
    salvarDados.mutate({
      nome: form.nome.trim(),
      email: form.email.trim(),
      telefone: form.telefone.trim() || null,
      cpf: form.cpf.trim() ? cpfDigitos(form.cpf) : undefined,
      password: form.senha ? form.senha : undefined,
      senhaAtual: precisaSenhaAtual ? form.senhaAtual : undefined,
      verificationToken: verificationToken ?? undefined,
    })
  }

  function enviarAvaliacao() {
    if (stars === 0 || !atendimentoParaAvaliar || !clienteId) return
    criarAvaliacao.mutate(
      {
        clienteId,
        agendamentoId: atendimentoParaAvaliar.id,
        estrelas: stars,
        comentario: comentario.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast.success('Obrigado pela sua avaliação!')
          setStars(0)
          setComentario('')
        },
      },
    )
  }

  async function sair() {
    await logoutCliente()
    limparCliente()
    // Limpa o cache do React Query (keys não são tenant-scoped) — isolamento
    // entre sessões/tenants.
    qc.clear()
    navigate('/login', { replace: true })
  }

  if (!cliente) return <div className="p-5 text-muted-foreground">Carregando…</div>
  const selos = selosNoCartao(cliente.fidelidadeSelos, fidelidade.meta)

  return (
    <div className="px-5 pt-14 pb-6 md:px-6 md:pt-8 md:pb-12">
      <div className="mb-5 flex items-center gap-3">
        <FotoEditavel
          nome={cliente.nome}
          fotoUrl={cliente.fotoUrl}
          fotoPropria={cliente.fotoPropria}
          iniciais={initials(cliente.nome)}
          className="size-11 border-[1.5px] border-gold bg-surface-3 font-bold text-gold"
          onEnviar={(imagem) => foto.enviar.mutateAsync(imagem)}
          onRemover={() => foto.remover.mutateAsync()}
          pendente={foto.enviar.isPending || foto.remover.isPending}
        />
        <div className="flex-1">
          <div className="text-base font-bold">Olá, {cliente.nome.split(' ')[0]}</div>
          {assinatura && <div className="text-[11.5px] text-gold">⭐ Assinante — {assinatura.planoNome}</div>}
        </div>
        <button
          onClick={sair}
          className="flex-none rounded-full border border-border px-2.5 py-1.5 text-[11.5px] text-muted-foreground hover:border-red-soft hover:text-red-soft"
        >
          Sair
        </button>
      </div>

      {/* Desktop: cartões em duas colunas (fluxo de alvenaria). */}
      <div className="md:columns-2 md:gap-4 md:[&>*]:break-inside-avoid">
      {telefonePendente && (
        <div className="mb-3.5 rounded-2xl border border-red/30 bg-red/8 p-4">
          <div className="text-[13.5px] font-bold text-red-soft">
            {semTelefone ? 'Cadastre seu telefone' : 'Confirme seu telefone'}
          </div>
          <div className="mt-1 text-[12.5px] leading-relaxed text-foreground/80">
            Você só poderá concluir seu cadastro depois de confirmar o telefone com o código recebido.
          </div>
          <button
            onClick={abrirEdicao}
            className="mt-2.5 rounded-lg bg-gold px-3.5 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
          >
            {semTelefone ? 'Cadastrar telefone' : 'Confirmar telefone'}
          </button>
        </div>
      )}

      <div className="mb-3.5 rounded-2xl border border-border bg-surface-2 p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[13.5px] font-bold">Meus dados</span>
          {!editandoDados && (
            <button onClick={abrirEdicao} className="text-xs font-semibold text-gold hover:underline">
              Editar
            </button>
          )}
        </div>

        {!editandoDados ? (
          <div className="flex flex-col gap-1.5 text-[12.5px]">
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Nome</span>
              <span className="truncate font-semibold">{cliente.nome}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">E-mail</span>
              <span className="truncate font-semibold">{cliente.email || '—'}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Telefone</span>
              <span className="truncate font-semibold">{cliente.telefone || '—'}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">CPF</span>
              <span className="truncate font-semibold">{cliente.cpf ? formatarCpf(cliente.cpf) : '—'}</span>
            </div>
          </div>
        ) : (
          <form onSubmit={submeterDados} className="flex flex-col gap-2.5">
            <div>
              <Label htmlFor="perfil-nome" className="mb-1 text-xs font-semibold">
                Nome
              </Label>
              <Input id="perfil-nome" value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} />
            </div>
            <div>
              <Label htmlFor="perfil-email" className="mb-1 text-xs font-semibold">
                E-mail
              </Label>
              <Input
                id="perfil-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="perfil-telefone" className="mb-1 text-xs font-semibold">
                Telefone
              </Label>
              <Input
                id="perfil-telefone"
                value={form.telefone}
                onChange={(e) => {
                  setForm((f) => ({ ...f, telefone: formatarTelefone(e.target.value) }))
                  setVerificationToken(null)
                }}
                placeholder="(11) 90000-0000"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={PHONE_MAX_LENGTH}
              />
            </div>
            {precisaVerificarTelefone && (
              <PhoneVerificationPanel
                key={telefoneDigitos(form.telefone)}
                phone={form.telefone}
                verified={verificationToken !== null}
                onVerified={setVerificationToken}
                recaptchaContainerId="account-phone-recaptcha"
              />
            )}
            <div>
              <Label htmlFor="perfil-cpf" className="mb-1 text-xs font-semibold">
                CPF
              </Label>
              <Input
                id="perfil-cpf"
                value={form.cpf}
                onChange={(e) => setForm((f) => ({ ...f, cpf: formatarCpf(e.target.value) }))}
                placeholder="000.000.000-00"
                inputMode="numeric"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">Necessário para pagamentos via PIX.</p>
            </div>
            <div>
              <Label htmlFor="perfil-senha" className="mb-1 text-xs font-semibold">
                Nova senha
              </Label>
              <PasswordInput
                id="perfil-senha"
                value={form.senha}
                onChange={(e) => setForm((f) => ({ ...f, senha: e.target.value }))}
                placeholder="Deixe em branco para manter a atual"
                autoComplete="new-password"
              />
            </div>
            {precisaSenhaAtual && (
              <div>
                <Label htmlFor="perfil-senha-atual" className="mb-1 text-xs font-semibold">
                  Senha atual
                </Label>
                <PasswordInput
                  id="perfil-senha-atual"
                  value={form.senhaAtual}
                  onChange={(e) => setForm((f) => ({ ...f, senhaAtual: e.target.value }))}
                  placeholder="Confirme sua senha atual"
                  autoComplete="current-password"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">Necessária para confirmar a troca de senha.</p>
              </div>
            )}
            <div className="mt-1 flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setEditandoDados(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="flex-1" disabled={salvarDados.isPending || !online}>
                {salvarDados.isPending ? 'Salvando…' : 'Salvar'}
              </Button>
            </div>
          </form>
        )}
      </div>

      <button
        onClick={() => navigate('/conta/assinaturas')}
        className="mb-3.5 flex w-full items-center gap-3 rounded-2xl border border-border bg-surface-2 p-4 text-left transition hover:border-gold/50 hover:bg-gold-soft"
      >
        <span className="flex size-9 items-center justify-center rounded-xl bg-gold-soft text-gold"><CreditCard size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-bold">Assinaturas e cartões</span>
          <span className="mt-0.5 block text-[11px] text-muted-foreground">Gerencie seu plano e formas de pagamento</span>
        </span>
        <ChevronRight size={17} className="text-muted-2" />
      </button>

      <button
        onClick={() => navigate('/conta/extrato')}
        className="mb-3.5 flex w-full items-center gap-3 rounded-2xl border border-border bg-surface-2 p-4 text-left transition hover:border-gold/50 hover:bg-gold-soft"
      >
        <span className="flex size-9 items-center justify-center rounded-xl bg-gold-soft text-gold"><ReceiptText size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-bold">Extrato de pagamentos</span>
          <span className="mt-0.5 block text-[11px] text-muted-foreground">Serviços, assinatura e estornos, mês a mês</span>
        </span>
        <ChevronRight size={17} className="text-muted-2" />
      </button>

      <NotificacoesButton variante="linha" publico="cliente" className="mb-3.5" />
      <InstallAppButton variante="linha" className="mb-3.5" />

      {assinatura && uso.length > 0 && (
        <div className="mb-3.5 rounded-2xl border border-border bg-surface-2 p-4">
          <div className="mb-3 flex justify-between text-[13.5px] font-bold">
            <span>Meu plano</span>
            <span className="text-xs font-normal text-gold">gerenciar</span>
          </div>
          {uso.map((u, i) => (
            <div key={i} className={i > 0 ? 'mt-3' : ''}>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-muted-foreground">{u.servicoNome}</span>
                <span className="font-bold">
                  {u.limite === null ? `${u.usados} usados · ilimitado` : `${u.usados} de ${u.limite} usados`}
                </span>
              </div>
              <div className="h-1.75 rounded bg-surface-3">
                <div
                  className="h-full rounded bg-gold"
                  style={{ width: u.limite === null ? '100%' : `${Math.min(100, (u.usados / u.limite) * 100)}%` }}
                />
              </div>
            </div>
          ))}
          {assinatura.usoCiclo && (
            <div className="mt-3 text-[11px] text-muted-2">
              Ciclo atual: {dataCurta(assinatura.usoCiclo.inicio)} a {dataCurta(assinatura.usoCiclo.fim)}
            </div>
          )}
        </div>
      )}

      <div className={`mb-3.5 grid gap-2.5 ${comCartao ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {comCartao && (
          <div className="rounded-2xl border border-border bg-surface-2 p-3.5">
            <div className="mb-2 text-xs text-muted-foreground">Fidelidade</div>
            <div className="mb-2 flex flex-wrap gap-1">
              {Array.from({ length: fidelidade.meta }, (_, i) => (
                <div key={i} className={`size-3.5 rounded-full ${i < selos ? 'bg-gold' : 'border border-border bg-surface-3'}`} />
              ))}
            </div>
            <div className="text-sm font-extrabold text-ink-gold">
              {selos} / {fidelidade.meta} <span className="text-[10.5px] font-normal text-muted-foreground">→ corte grátis</span>
            </div>
          </div>
        )}
        <div className="rounded-2xl border border-border bg-surface-2 p-3.5">
          <div className="mb-2 text-xs text-muted-foreground">Créditos</div>
          <div className="text-xl font-extrabold text-green-soft">{formatBRL(cliente.creditos)}</div>
        </div>
      </div>

      {atendimentoParaAvaliar && (
        <div className="mb-3.5 rounded-2xl border border-border bg-surface-2 p-4">
          <div className="mb-1.5 text-[13.5px] font-bold">Avalie seu atendimento</div>
          <div className="mb-3 text-xs text-muted-foreground">
            {atendimentoParaAvaliar.servicoNome} · {rotuloData(atendimentoParaAvaliar.data, hojeISO)} com{' '}
            {barbeiros.find((b) => b.id === atendimentoParaAvaliar.barbeiroId)?.nome ?? 'seu barbeiro'}
          </div>
          <div className="mb-3 flex gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} onClick={() => setStars(n)}>
                <Star className={`size-6.5 ${n <= stars ? 'fill-gold text-gold' : 'text-line-strong'}`} />
              </button>
            ))}
          </div>
          <input
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            placeholder="Deixe um comentário (opcional)…"
            className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm outline-none focus:border-gold"
          />
          <button
            onClick={enviarAvaliacao}
            disabled={stars === 0 || criarAvaliacao.isPending || !online}
            className={`mt-2.5 w-full rounded-lg py-2.5 text-sm font-bold ${stars > 0 ? 'bg-gold text-primary-foreground' : 'bg-surface-3 text-muted-2'}`}
          >
            {criarAvaliacao.isPending ? 'Enviando…' : 'Enviar avaliação'}
          </button>
        </div>
      )}

      </div>

      {/* Nas colunas do desktop a margem do último cartão some: o espaço vem daqui. */}
      <div className="md:mt-5 md:flex md:justify-end">
        <button
          onClick={() => {
            if (telefonePendente) {
              abrirEdicao()
              return
            }
            resetBooking()
            navigate('/agendar')
          }}
          className="w-full rounded-xl bg-gold py-3.5 text-[14.5px] font-bold text-primary-foreground shadow-[0_8px_30px_color-mix(in_srgb,var(--gold)_25%,transparent)] hover:bg-gold-hover md:w-auto md:px-10"
        >
          {telefonePendente ? 'Confirme seu telefone para agendar' : 'Agendar novo horário'}
        </button>
      </div>
    </div>
  )
}
