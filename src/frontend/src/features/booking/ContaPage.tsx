import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Star } from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useCliente } from '@/features/clientes/api'
import { useAssinantes } from '@/features/assinaturas/api'
import { useAvaliacoesDoCliente, useCreateAvaliacao } from '@/features/avaliacoes/api'
import { useAgendamentosDoCliente, useUpdateAgendamento } from '@/features/agenda/api'
import { useBarbeiros, useServicos } from '@/features/catalogo/api'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { formatBRL, formatMinutesToTime, initials } from '@/lib/format'
import { cpfDigitos, cpfValido, formatarCpf } from '@/lib/cpf'
import { formatarTelefone, PHONE_MAX_LENGTH, telefoneValido } from '@/lib/phone'
import { useAuthStore } from '@/store/auth-store'
import { atualizarPerfilCliente, logoutCliente } from '@/features/auth/api'
import type { Agendamento } from '@/types/domain'

function parseUso(label: string) {
  const matches = [...label.matchAll(/(\d+)\/(\d+)\s*([a-zçãáâéê]+)/gi)]
  return matches.map((m) => ({ usados: Number(m[1]), total: Number(m[2]), label: m[3] }))
}

/** "Hoje" para a data atual; senão a data curta (ex.: "12 ago"). */
function rotuloData(iso: string, hojeISO: string): string {
  if (iso === hojeISO) return 'Hoje'
  return format(new Date(`${iso}T00:00:00`), 'd MMM', { locale: ptBR })
}

/** Rótulo dos atendimentos ainda não realizados. */
const STATUS_LABEL: Record<string, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  andamento: 'Em atendimento',
}

export function ContaPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const qc = useQueryClient()
  const clienteId = useAuthStore((s) => s.cliente?.id)
  const clienteToken = useAuthStore((s) => s.clienteToken)
  const setCliente = useAuthStore((s) => s.setCliente)
  const limparCliente = useAuthStore((s) => s.clearCliente)

  const { data: cliente } = useCliente(clienteId)
  const { data: assinantes = [] } = useAssinantes()
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: servicos = [] } = useServicos()
  const { data: meusAgendamentos = [] } = useAgendamentosDoCliente(clienteId)
  const { data: avaliacoes = [] } = useAvaliacoesDoCliente(clienteId)
  const atualizarAgendamento = useUpdateAgendamento()
  const criarAvaliacao = useCreateAvaliacao()

  const [aCancelar, setACancelar] = useState<Agendamento | null>(null)
  const [stars, setStars] = useState(0)
  const [comentario, setComentario] = useState('')

  const hojeISO = format(new Date(), 'yyyy-MM-dd')
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes()
  const assinatura = assinantes.find((a) => a.clienteId === clienteId)

  // Atendimento ainda por vir e ativo — cancelável pelo cliente: não concluído/
  // faltou/cancelado e no futuro (ou hoje mais tarde).
  const ehFuturoAtivo = (a: Agendamento) =>
    a.status !== 'concluido' &&
    a.status !== 'noshow' &&
    a.status !== 'cancelado' &&
    (a.data > hojeISO || (a.data === hojeISO && a.inicioMin >= nowMin))

  // Próximo = primeiro atendimento ativo ainda por vir (destaque com ações).
  const proximo = meusAgendamentos
    .filter(ehFuturoAtivo)
    .sort((a, b) => a.data.localeCompare(b.data) || a.inicioMin - b.inicioMin)[0]

  // Lista completa dos agendamentos do cliente (futuros e passados), do mais
  // recente ao mais antigo — inclui o próximo, que também aparece no destaque.
  const agendamentos = [...meusAgendamentos].sort(
    (a, b) => b.data.localeCompare(a.data) || b.inicioMin - a.inicioMin,
  )
  // Avaliação é vinculada ao atendimento: mapeia o que já foi avaliado e escolhe
  // o concluído mais recente ainda sem avaliação (a lista já está em ordem desc).
  const avaliadoPorAgendamento = new Map(avaliacoes.map((av) => [av.agendamentoId, av]))
  const atendimentoParaAvaliar = agendamentos.find(
    (a) => a.status === 'concluido' && !avaliadoPorAgendamento.has(a.id),
  )
  const barbeiroProximo = barbeiros.find((b) => b.id === proximo?.barbeiroId)

  const uso = useMemo(() => (assinatura ? parseUso(assinatura.usoCicloLabel) : []), [assinatura])

  // --- Meus dados (edição do cadastro) ---
  const [editandoDados, setEditandoDados] = useState(false)
  const [form, setForm] = useState({ nome: '', email: '', telefone: '', cpf: '', senha: '', senhaAtual: '' })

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
    setEditandoDados(true)
  }

  // Sem telefone (típico de conta criada via Google) o cliente não pode agendar.
  const semTelefone = !!cliente && !cliente.telefone?.trim()

  // Ao ser mandado do agendamento para cá (?completar=telefone), abre a edição e
  // avisa — uma única vez.
  const avisouTelefone = useRef(false)
  useEffect(() => {
    if (!avisouTelefone.current && params.get('completar') === 'telefone' && semTelefone) {
      avisouTelefone.current = true
      abrirEdicao()
      toast.warning('Cadastre seu telefone para poder agendar.')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, semTelefone])

  const salvarDados = useMutation({
    mutationFn: atualizarPerfilCliente,
    onSuccess: (atualizado) => {
      // Reflete a mudança na sessão e recarrega os dados exibidos.
      if (clienteToken) setCliente(clienteToken, atualizado)
      qc.invalidateQueries({ queryKey: ['clientes'] })
      toast.success('Dados atualizados')
      setEditandoDados(false)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível salvar seus dados'),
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
    salvarDados.mutate({
      nome: form.nome.trim(),
      email: form.email.trim(),
      telefone: form.telefone.trim() || null,
      cpf: form.cpf.trim() ? cpfDigitos(form.cpf) : undefined,
      password: form.senha ? form.senha : undefined,
      senhaAtual: precisaSenhaAtual ? form.senhaAtual : undefined,
    })
  }

  function cancelar() {
    if (!aCancelar) return
    atualizarAgendamento.mutate(
      { id: aCancelar.id, patch: { status: 'cancelado' } },
      { onSuccess: () => toast.success('Agendamento cancelado — crédito devolvido à sua conta') },
    )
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
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível enviar a avaliação'),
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

  return (
    <div className="p-5 pb-10">
      <div className="mb-5 flex items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-full border-[1.5px] border-gold bg-surface-3 font-bold text-gold">
          {initials(cliente.nome)}
        </div>
        <div className="flex-1">
          <div className="text-base font-bold">Olá, {cliente.nome.split(' ')[0]}</div>
          {assinatura && <div className="text-[11.5px] text-gold">⭐ Assinante — {assinatura.planoNome}</div>}
        </div>
        <div className="flex flex-none items-center gap-1.5">
          <button
            onClick={() => navigate('/')}
            className="rounded-full border border-border px-2.5 py-1.5 text-[11.5px] text-muted-foreground hover:border-gold hover:text-gold"
          >
            ver site
          </button>
          <button
            onClick={sair}
            className="rounded-full border border-border px-2.5 py-1.5 text-[11.5px] text-muted-foreground hover:border-red-soft hover:text-red-soft"
          >
            Sair
          </button>
        </div>
      </div>

      {semTelefone && (
        <div className="mb-3.5 rounded-2xl border border-[#3a2626] bg-red/8 p-4">
          <div className="text-[13.5px] font-bold text-red-soft">Cadastre seu telefone</div>
          <div className="mt-1 text-[12.5px] leading-relaxed text-foreground/80">
            Você só poderá fazer agendamentos depois de informar um telefone de contato.
          </div>
          <button
            onClick={abrirEdicao}
            className="mt-2.5 rounded-lg bg-gold px-3.5 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
          >
            Cadastrar telefone
          </button>
        </div>
      )}

      {proximo && (
        <div className="mb-3.5 rounded-2xl border border-gold/45 bg-gold-soft p-4">
          <div className="mb-2 text-[10.5px] font-bold tracking-wide text-gold-text uppercase">Próximo agendamento</div>
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className="text-[14.5px] font-bold">
                {proximo.servicoNome} · {rotuloData(proximo.data, hojeISO)} {formatMinutesToTime(proximo.inicioMin)}
              </div>
              <div className="mt-0.5 text-xs text-foreground/80">
                com {barbeiroProximo?.nome} {proximo.assinante && '· incluído no plano'}
              </div>
            </div>
          </div>
          <div className="mt-3.5 flex gap-2.5">
            <button
              onClick={() => navigate('/agendar')}
              className="flex-1 rounded-lg border border-gold/50 py-2 text-[12.5px] font-semibold text-ink-gold hover:bg-gold-soft"
            >
              Reagendar
            </button>
            <button
              onClick={() => setACancelar(proximo)}
              className="flex-1 rounded-lg border border-[#3a2626] py-2 text-[12.5px] font-semibold text-red-soft hover:bg-red/8"
            >
              Cancelar
            </button>
          </div>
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
                onChange={(e) => setForm((f) => ({ ...f, telefone: formatarTelefone(e.target.value) }))}
                placeholder="(11) 90000-0000"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={PHONE_MAX_LENGTH}
              />
            </div>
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
              <Button type="submit" className="flex-1" disabled={salvarDados.isPending}>
                {salvarDados.isPending ? 'Salvando…' : 'Salvar'}
              </Button>
            </div>
          </form>
        )}
      </div>

      {assinatura && uso.length > 0 && (
        <div className="mb-3.5 rounded-2xl border border-border bg-surface-2 p-4">
          <div className="mb-3 flex justify-between text-[13.5px] font-bold">
            <span>Meu plano</span>
            <span className="text-xs font-normal text-gold">gerenciar</span>
          </div>
          {uso.map((u, i) => (
            <div key={i} className={i > 0 ? 'mt-3' : ''}>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-muted-foreground capitalize">{u.label}</span>
                <span className="font-bold">
                  {u.usados} de {u.total} usados
                </span>
              </div>
              <div className="h-1.75 rounded bg-surface-3">
                <div className="h-full rounded bg-gold" style={{ width: `${(u.usados / u.total) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mb-3.5 grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-border bg-surface-2 p-3.5">
          <div className="mb-2 text-xs text-muted-foreground">Fidelidade</div>
          <div className="mb-2 flex gap-1">
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className={`size-3.5 rounded-full ${i < cliente.fidelidadeSelos ? 'bg-gold' : 'border border-border bg-surface-3'}`} />
            ))}
          </div>
          <div className="text-sm font-extrabold text-ink-gold">
            {cliente.fidelidadeSelos} / 10 <span className="text-[10.5px] font-normal text-muted-foreground">→ corte grátis</span>
          </div>
        </div>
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
                <Star className={`size-6.5 ${n <= stars ? 'fill-gold text-gold' : 'text-[#33333a]'}`} />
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
            disabled={stars === 0 || criarAvaliacao.isPending}
            className={`mt-2.5 w-full rounded-lg py-2.5 text-sm font-bold ${stars > 0 ? 'bg-gold text-primary-foreground' : 'bg-surface-3 text-muted-2'}`}
          >
            {criarAvaliacao.isPending ? 'Enviando…' : 'Enviar avaliação'}
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-surface-2 p-4">
        <div className="mb-2.5 text-[13.5px] font-bold">Meus agendamentos</div>
        {agendamentos.length === 0 ? (
          <div className="py-4 text-center text-sm text-muted-foreground">Você ainda não tem agendamentos.</div>
        ) : (
          agendamentos.map((a) => {
            const cancelado = a.status === 'cancelado'
            const noshow = a.status === 'noshow'
            const concluido = a.status === 'concluido'
            const preco = servicos.find((s) => s.id === a.servicoId)?.preco
            const avaliacao = avaliadoPorAgendamento.get(a.id)
            return (
              <div key={a.id} className="flex items-center gap-2.5 border-t border-[#222] py-2.5">
                <div className="w-12 flex-none text-center text-[10.5px] leading-tight font-semibold text-muted-foreground">
                  {rotuloData(a.data, hojeISO)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className={`truncate text-[13px] font-semibold ${cancelado ? 'line-through opacity-70' : ''}`}>
                    {a.servicoNome}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {barbeiros.find((b) => b.id === a.barbeiroId)?.nome} · {formatMinutesToTime(a.inicioMin)}
                    {avaliacao && <span className="text-gold"> · ★ {avaliacao.estrelas}</span>}
                  </div>
                </div>
                {cancelado ? (
                  <div className="text-xs font-bold text-muted-foreground">Cancelado</div>
                ) : noshow ? (
                  <div className="text-xs font-bold text-red-soft">Falta</div>
                ) : concluido ? (
                  <div className="text-xs font-bold text-gold">
                    {a.assinante ? 'Plano' : preco != null ? formatBRL(preco) : '—'}
                  </div>
                ) : (
                  <div className="flex flex-none flex-col items-end gap-1">
                    <div className="text-xs font-bold text-gold-text">{STATUS_LABEL[a.status] ?? 'Agendado'}</div>
                    {/* Todo futuro ativo é cancelável direto — menos o que já está
                        no destaque "Próximo agendamento" (cancela por lá). Antes,
                        só o próximo tinha ação: os demais só liberavam depois de
                        cancelar o anterior. */}
                    {ehFuturoAtivo(a) && a.id !== proximo?.id && (
                      <button
                        onClick={() => setACancelar(a)}
                        className="text-[11px] font-semibold text-red-soft hover:underline"
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      <button
        onClick={() => (semTelefone ? abrirEdicao() : navigate('/agendar'))}
        className="mt-4.5 w-full rounded-xl bg-gold py-3.5 text-[14.5px] font-bold text-primary-foreground hover:bg-gold-hover"
      >
        {semTelefone ? 'Cadastre seu telefone para agendar' : 'Agendar novo horário'}
      </button>

      <ConfirmDialog
        open={!!aCancelar}
        onOpenChange={(aberto) => {
          if (!aberto) setACancelar(null)
        }}
        title="Cancelar seu agendamento?"
        description={
          aCancelar
            ? `${aCancelar.servicoNome} — ${rotuloData(aCancelar.data, hojeISO)} às ${formatMinutesToTime(aCancelar.inicioMin)}.`
            : ''
        }
        confirmLabel="Cancelar"
        cancelLabel="Manter horário"
        onConfirm={cancelar}
      >
        <div className="rounded-lg border border-gold/35 bg-gold-soft p-3 text-[12.5px] leading-relaxed text-[#d8c98a]">
          Cancelamento com +2h de antecedência: <b>crédito integral na sua conta</b>. Este horário volta ao seu saldo do
          plano.
        </div>
      </ConfirmDialog>
    </div>
  )
}
