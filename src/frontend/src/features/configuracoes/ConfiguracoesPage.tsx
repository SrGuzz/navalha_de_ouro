import { useState } from 'react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { maskCnpj, CNPJ_MAX_LENGTH } from '@/lib/masks'
import { formatarTelefone, PHONE_MAX_LENGTH, telefoneValido } from '@/lib/phone'
import { DIAS_LONGOS, formatarMinutos } from '@/lib/expediente'
import { ROLE_INFO } from '@/store/session-store'
import { useBarbearia, useUpdateBarbearia, useUsuarios } from './api'
import { UsuarioDialog } from './UsuarioDialog'
import { RegrasAgendamentoTab } from './RegrasAgendamentoTab'
import { IntegracoesTab } from './IntegracoesTab'
import { FidelidadeTab } from './FidelidadeTab'
import { DivulgacaoTab } from './DivulgacaoTab'
import { AparenciaTab } from './AparenciaTab'
import { ProtecaoFaltasTab } from './ProtecaoFaltasTab'
import { PERFIL_STYLE } from './data'
import type { PerfilStaff } from './data'
import type { HorarioFuncionamento, Usuario } from '@/types/domain'

/** Opções de meia em meia hora, das 6h às 23h. */
const OPCOES_HORA = Array.from({ length: 35 }, (_, i) => 360 + i * 30)

const TABS = [
  { id: 'dados', label: 'Dados da barbearia' },
  { id: 'horarios', label: 'Horários' },
  { id: 'divulgacao', label: 'Divulgação' },
  { id: 'aparencia', label: 'Aparência do site' },
  { id: 'regras', label: 'Regras de agendamento' },
  { id: 'protecao', label: 'Proteção contra faltas' },
  { id: 'fidelidade', label: 'Fidelidade' },
  { id: 'integracoes', label: 'Integrações' },
  { id: 'usuarios', label: 'Usuários e permissões' },
]

export function ConfiguracoesPage() {
  // ?aba=divulgacao (ex.: notificação de boas-vindas) abre direto na aba.
  const [tab, setTab] = useState(() => {
    const aba = new URLSearchParams(window.location.search).get('aba')
    return TABS.some((t) => t.id === aba) ? (aba as string) : 'dados'
  })

  const { data: barbearia } = useBarbearia()
  const salvarBarbearia = useUpdateBarbearia()

  // Rascunho local: o usuário mexe nos toggles e salva de uma vez.
  const [horarios, setHorarios] = useState<HorarioFuncionamento[] | null>(null)
  const horariosEditaveis = horarios ?? barbearia?.horarios ?? []

  function alterarDia(indice: number, mudanca: Partial<HorarioFuncionamento>) {
    setHorarios(horariosEditaveis.map((h, i) => (i === indice ? { ...h, ...mudanca } : h)))
  }

  function salvarHorarios() {
    salvarBarbearia.mutate(
      { horarios: horariosEditaveis },
      {
        onSuccess: () => {
          toast.success('Horário de funcionamento atualizado')
          setHorarios(null) // volta a espelhar o servidor
        },
        onError: () => {},
      },
    )
  }

  // Dados cadastrais: mesmo padrão de rascunho dos horários. O endereço daqui é
  // o que alimenta o mapa exibido na página de agendamento do cliente.
  const [dados, setDados] = useState<{ nome: string; cnpj: string; whatsapp: string; endereco: string } | null>(null)
  const dadosEditaveis = dados ?? {
    nome: barbearia?.nome ?? '',
    cnpj: barbearia?.cnpj ?? '',
    whatsapp: barbearia?.whatsapp ?? '',
    endereco: barbearia?.endereco ?? '',
  }

  function alterarDado(campo: keyof typeof dadosEditaveis, valor: string) {
    setDados({ ...dadosEditaveis, [campo]: valor })
  }

  function salvarDados() {
    if (dadosEditaveis.whatsapp.trim() && !telefoneValido(dadosEditaveis.whatsapp)) {
      toast.error('WhatsApp inválido. Informe um DDD e número válidos.')
      return
    }

    salvarBarbearia.mutate(
      {
        nome: dadosEditaveis.nome,
        cnpj: dadosEditaveis.cnpj || null,
        whatsapp: dadosEditaveis.whatsapp || null,
        endereco: dadosEditaveis.endereco || null,
      },
      {
        onSuccess: () => {
          toast.success('Dados da barbearia salvos')
          setDados(null) // volta a espelhar o servidor
        },
        onError: () => {},
      },
    )
  }

  const { data: usuarios = [], isLoading: carregandoUsuarios } = useUsuarios()
  const [usuarioDialogOpen, setUsuarioDialogOpen] = useState(false)
  // null = criar; preenchido = editar aquele usuário.
  const [usuarioEmEdicao, setUsuarioEmEdicao] = useState<Usuario | null>(null)

  function abrirUsuario(usuario: Usuario | null) {
    setUsuarioEmEdicao(usuario)
    setUsuarioDialogOpen(true)
  }

  return (
    <div>
      <h1 className="mb-4.5 font-display text-2xl text-ink">Configurações</h1>

      <div className="mb-4 flex w-fit flex-wrap gap-1.5 rounded-lg border border-border bg-surface-1 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'rounded-md px-3.5 py-1.5 text-[12.5px] font-semibold',
              t.id === tab ? 'bg-gold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'dados' && (
        <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label htmlFor="barbearia-nome" className="mb-1.5 text-xs font-semibold">
                Nome da barbearia
              </Label>
              <Input
                id="barbearia-nome"
                value={dadosEditaveis.nome}
                onChange={(e) => alterarDado('nome', e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="barbearia-cnpj" className="mb-1.5 text-xs font-semibold">
                CNPJ
              </Label>
              <Input
                id="barbearia-cnpj"
                inputMode="numeric"
                maxLength={CNPJ_MAX_LENGTH}
                placeholder="00.000.000/0000-00"
                value={maskCnpj(dadosEditaveis.cnpj)}
                onChange={(e) => alterarDado('cnpj', maskCnpj(e.target.value))}
              />
            </div>
            <div>
              <Label htmlFor="barbearia-whatsapp" className="mb-1.5 text-xs font-semibold">
                WhatsApp
              </Label>
              <Input
                id="barbearia-whatsapp"
                value={dadosEditaveis.whatsapp}
                onChange={(e) => alterarDado('whatsapp', formatarTelefone(e.target.value))}
                placeholder="(11) 90000-0000"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={PHONE_MAX_LENGTH}
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="barbearia-endereco" className="mb-1.5 text-xs font-semibold">
                Endereço
              </Label>
              <Input
                id="barbearia-endereco"
                value={dadosEditaveis.endereco}
                onChange={(e) => alterarDado('endereco', e.target.value)}
                placeholder="Rua, número — bairro, cidade/UF"
              />
              <p className="mt-1.5 text-[11.5px] text-muted-foreground">
                Este endereço aparece e localiza o mapa na página de agendamento do cliente.
              </p>
            </div>
          </div>
          <Button className="mt-4.5" onClick={salvarDados} disabled={salvarBarbearia.isPending}>
            Salvar alterações
          </Button>
        </div>
      )}

      {tab === 'horarios' && (
        <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5">
          <p className="mb-3 text-[12.5px] text-muted-foreground">
            Marque em quais dias a barbearia abre e o horário de cada um. Dias fechados bloqueiam agendamento — na
            agenda interna e no site.
          </p>
          {/* Cabeçalho: sem ele o switch da direita fica sem significado —
              parecia "habilitar edição" em vez de "abre neste dia". */}
          <div className="grid grid-cols-[110px_1fr_128px] items-center gap-3 border-b border-border pb-1.5 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">
            <div>Dia</div>
            <div>Horário de atendimento</div>
            <div className="text-right">Abre neste dia?</div>
          </div>

          {horariosEditaveis.map((h, idx) => (
            <div
              key={idx}
              className="grid grid-cols-[110px_1fr_128px] items-center gap-3 border-b border-[#222] py-2.5 last:border-0"
            >
              <div className={cn('text-[13px] font-semibold', h.aberto ? 'text-foreground' : 'text-muted-2')}>
                {DIAS_LONGOS[idx]}
              </div>
              {h.aberto ? (
                <div className="flex items-center gap-1.5 text-[13px]">
                  <select
                    aria-label={`Abertura ${DIAS_LONGOS[idx]}`}
                    value={h.inicioMin}
                    onChange={(e) => alterarDia(idx, { inicioMin: Number(e.target.value) })}
                    className="rounded-md border border-border bg-surface-3 px-2 py-1 outline-none focus:border-gold"
                  >
                    {OPCOES_HORA.map((m) => (
                      <option key={m} value={m}>
                        {formatarMinutos(m)}
                      </option>
                    ))}
                  </select>
                  <span className="text-muted-2">até</span>
                  <select
                    aria-label={`Fechamento ${DIAS_LONGOS[idx]}`}
                    value={h.fimMin}
                    onChange={(e) => alterarDia(idx, { fimMin: Number(e.target.value) })}
                    className="rounded-md border border-border bg-surface-3 px-2 py-1 outline-none focus:border-gold"
                  >
                    {OPCOES_HORA.filter((m) => m > h.inicioMin).map((m) => (
                      <option key={m} value={m}>
                        {formatarMinutos(m)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="text-[13px] text-muted-2">Não atende neste dia</div>
              )}
              {/* O estado vem escrito ao lado do switch: sozinho, um toggle não
                  diz se o que está ligado é "aberto" ou outra coisa. */}
              <label className="flex cursor-pointer items-center justify-end gap-2">
                <span
                  className={cn('text-[12.5px] font-semibold', h.aberto ? 'text-green-soft' : 'text-muted-2')}
                >
                  {h.aberto ? 'Aberto' : 'Fechado'}
                </span>
                <Switch
                  aria-label={`Abrir ${DIAS_LONGOS[idx]}`}
                  checked={h.aberto}
                  onCheckedChange={(v) => alterarDia(idx, { aberto: v })}
                />
              </label>
            </div>
          ))}
          <Button className="mt-4.5" onClick={salvarHorarios} disabled={salvarBarbearia.isPending}>
            Salvar horários
          </Button>
        </div>
      )}

      {tab === 'divulgacao' && <DivulgacaoTab />}

      {tab === 'aparencia' && <AparenciaTab />}

      {tab === 'regras' && <RegrasAgendamentoTab />}

      {tab === 'protecao' && <ProtecaoFaltasTab />}

      {tab === 'fidelidade' && <FidelidadeTab />}

      {tab === 'integracoes' && <IntegracoesTab />}

      {tab === 'usuarios' && (
        <div className="max-w-180">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-[12.5px] text-muted-foreground">
              Quem tem acesso ao painel e o que cada perfil enxerga.
            </p>
            <Button onClick={() => abrirUsuario(null)}>+ Novo usuário</Button>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-surface-1">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-surface-2 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">
                  <th className="px-4 py-2.5 text-left">Usuário</th>
                  <th className="px-4 py-2.5 text-left">E-mail</th>
                  <th className="px-4 py-2.5 text-left">Perfil</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {carregandoUsuarios && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                      Carregando…
                    </td>
                  </tr>
                )}
                {!carregandoUsuarios && usuarios.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                      Nenhum usuário com acesso ao painel.
                    </td>
                  </tr>
                )}
                {usuarios.map((u) => (
                  <tr key={u.id} className="border-b border-[#202020] last:border-0">
                    <td className="px-4 py-3 font-semibold">{u.nome}</td>
                    <td className="px-4 py-3 text-[12.5px] text-muted-foreground">{u.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          'rounded-full px-2.5 py-1 text-[11px] font-semibold',
                          PERFIL_STYLE[u.perfil as PerfilStaff],
                        )}
                      >
                        {ROLE_INFO[u.perfil].label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => abrirUsuario(u)}
                        className="text-xs text-muted-foreground hover:text-gold"
                      >
                        Editar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <UsuarioDialog open={usuarioDialogOpen} onOpenChange={setUsuarioDialogOpen} usuario={usuarioEmEdicao} />
    </div>
  )
}
