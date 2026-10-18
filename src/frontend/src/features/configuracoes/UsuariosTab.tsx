import { useMemo, useState } from 'react'
import { Check, Lock, Pencil, Search, ShieldCheck, UserCheck, UserPlus, UserX, Users } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { initials } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/store/auth-store'
import { ROLE_INFO, getNavItems } from '@/store/session-store'
import type { Usuario } from '@/types/domain'
import { useAcessoUsuario, useUsuarios } from './api'
import { PERFIL_STYLE, PERFIS_STAFF, type PerfilStaff } from './data'
import { UsuarioDialog } from './UsuarioDialog'
import { EscolhaConfig, LayoutConfig, NotaConfig, ResumoConfig, SecaoConfig } from './ui'

/** Todas as áreas do painel (o menu do dono), para comparar o que cada perfil vê. */
const AREAS = getNavItems('dono')

function SeloPerfil({ perfil }: { perfil: Usuario['perfil'] }) {
  return (
    <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap', PERFIL_STYLE[perfil as PerfilStaff])}>
      {ROLE_INFO[perfil].label}
    </span>
  )
}

function Avatar({ nome }: { nome: string }) {
  return (
    <span aria-hidden className="flex size-9 flex-none items-center justify-center rounded-full border border-gold/25 bg-gold/10 text-[12px] font-bold text-gold">
      {initials(nome)}
    </span>
  )
}

/**
 * Usuários e permissões: quem entra no painel, com busca, e o que cada perfil
 * enxerga. As permissões vêm do mesmo mapa que monta o menu (ROLE_INFO) — a
 * autorização de verdade continua no servidor.
 */
export function UsuariosTab() {
  const { data: usuarios = [], isLoading } = useUsuarios()
  const meuId = useAuthStore((s) => s.admin?.id)
  const [busca, setBusca] = useState('')
  const [dialogAberto, setDialogAberto] = useState(false)
  // null = criar; preenchido = editar aquele usuário.
  const [emEdicao, setEmEdicao] = useState<Usuario | null>(null)
  const [perfilVisto, setPerfilVisto] = useState<PerfilStaff>('dono')
  const [aDesativar, setADesativar] = useState<Usuario | null>(null)
  const acesso = useAcessoUsuario()

  function mudarAcesso(u: Usuario, ativo: boolean) {
    acesso.mutate(
      { id: u.id, ativo },
      {
        onSuccess: () => {
          setADesativar(null)
          toast.success(ativo ? `Acesso de ${u.nome} reativado.` : `Acesso de ${u.nome} desativado.`)
        },
      },
    )
  }

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    if (!termo) return usuarios
    return usuarios.filter((u) => u.nome.toLowerCase().includes(termo) || u.email.toLowerCase().includes(termo))
  }, [usuarios, busca])
  const ativos = usuarios.filter((u) => u.ativo !== false)
  const porPerfil = PERFIS_STAFF.map((p) => ({ perfil: p, total: ativos.filter((u) => u.perfil === p).length }))
  const acessosDoPerfil = new Set(ROLE_INFO[perfilVisto].navIds)

  function abrir(usuario: Usuario | null) {
    setEmEdicao(usuario)
    setDialogAberto(true)
  }

  const souEu = (u: Usuario) => meuId !== undefined && String(u.id) === String(meuId)

  return (
    <LayoutConfig
      resumo={
        <>
          <ResumoConfig icone={Users} titulo="Resumo de usuários" descricao="Quantas pessoas acessam o painel, por perfil.">
            <div className="flex items-baseline gap-2">
              <span className="text-[28px] leading-none font-bold text-ink">{ativos.length}</span>
              <span className="text-[12.5px] text-muted-foreground">{ativos.length === 1 ? 'usuário com acesso' : 'usuários com acesso'}</span>
            </div>
            <ul className="mt-3 grid grid-cols-2 gap-2">
              {porPerfil.map(({ perfil, total }) => (
                <li key={perfil} className="rounded-xl border border-border bg-surface-1/60 px-3 py-2.5">
                  <div className="text-[18px] leading-tight font-bold text-ink">{total}</div>
                  <div className="text-[11.5px] text-muted-foreground">{ROLE_INFO[perfil].label}</div>
                </li>
              ))}
            </ul>
          </ResumoConfig>

          <ResumoConfig icone={ShieldCheck} titulo="Permissões do perfil" descricao="Escolha um perfil para ver as áreas do painel que ele acessa.">
            <EscolhaConfig
              rotulo="Perfil"
              opcoes={PERFIS_STAFF.map((p) => ({ valor: p, rotulo: ROLE_INFO[p].label }))}
              valor={perfilVisto}
              onChange={setPerfilVisto}
            />
            <p className="mt-3 text-[12px] text-muted-foreground">{ROLE_INFO[perfilVisto].desc}.</p>
            <ul aria-label={`Acessos do perfil ${ROLE_INFO[perfilVisto].label}`} className="mt-2 space-y-1.5">
              {AREAS.map((a) => {
                const pode = acessosDoPerfil.has(a.id)
                return (
                  <li key={a.id} className={cn('flex items-center gap-2 text-[12.5px]', pode ? 'text-foreground' : 'text-muted-2')}>
                    {pode ? (
                      <Check className="size-3.5 flex-none text-green" aria-hidden />
                    ) : (
                      <Lock className="size-3.5 flex-none" aria-hidden />
                    )}
                    <span className={cn(!pode && 'line-through decoration-muted-2/50')}>{a.label}</span>
                    <span className="sr-only">{pode ? '(acessa)' : '(sem acesso)'}</span>
                  </li>
                )
              })}
            </ul>
            {perfilVisto === 'barbeiro' && (
              <p className="mt-2.5 text-[11.5px] leading-snug text-muted-2">
                O barbeiro vê apenas os agendamentos dele, os clientes desses agendamentos e suas comissões.
              </p>
            )}
          </ResumoConfig>

          <NotaConfig tom="importante" titulo="Segurança">
            Cada pessoa deve ter o próprio login — não compartilhe senhas. Quando alguém sair da equipe, desative o acesso
            dessa pessoa: ela sai do painel na hora e o histórico continua.
          </NotaConfig>
        </>
      }
    >
      <SecaoConfig
        id="usuarios"
        icone={Users}
        titulo="Usuários com acesso"
        descricao="Quem entra no painel da barbearia e com qual perfil."
        acao={
          <Button type="button" onClick={() => abrir(null)}>
            <UserPlus className="size-4" aria-hidden /> Novo usuário
          </Button>
        }
      >
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-2" aria-hidden />
          <Input
            type="search"
            aria-label="Buscar usuário"
            placeholder="Buscar por nome ou e-mail"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="pl-9"
          />
        </div>

        {isLoading ? (
          <p className="rounded-xl border border-border px-4 py-6 text-center text-[13px] text-muted-foreground">Carregando…</p>
        ) : filtrados.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-[13px] text-muted-foreground">
            {usuarios.length === 0 ? 'Nenhum usuário com acesso ao painel.' : 'Nenhum usuário encontrado com essa busca.'}
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-[13px]">
              <thead className="hidden sm:table-header-group">
                <tr className="bg-surface-1/70 text-[11px] font-semibold tracking-wide text-muted-2 uppercase">
                  <th className="px-4 py-2.5 text-left">Usuário</th>
                  <th className="hidden px-4 py-2.5 text-left 2xl:table-cell">E-mail</th>
                  <th className="px-4 py-2.5 text-left">Perfil</th>
                  <th className="px-4 py-2.5 text-right">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((u) => (
                  <tr key={u.id} className="border-b border-border/60 last:border-0">
                    <td className="px-3 py-3 sm:px-4">
                      <div className="flex items-center gap-3">
                        <Avatar nome={u.nome} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-ink">{u.nome}</span>
                            {souEu(u) && <span className="rounded-full bg-highlight-soft px-2 py-0.5 text-[10.5px] font-semibold text-muted-foreground">Você</span>}
                            {u.ativo === false && (
                              <span className="rounded-full border border-border px-2 py-0.5 text-[10.5px] font-semibold text-muted-foreground">Acesso desativado</span>
                            )}
                          </div>
                          {/* Até telas bem largas o e-mail fica embaixo do nome (com o resumo ao lado, a coluna espremia os nomes). */}
                          <div className="truncate text-[12px] text-muted-foreground 2xl:hidden">{u.email}</div>
                          <div className="mt-1.5 sm:hidden">
                            <SeloPerfil perfil={u.perfil} />
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 text-[12.5px] text-muted-foreground 2xl:table-cell">{u.email}</td>
                    <td className="hidden px-4 py-3 sm:table-cell">
                      <SeloPerfil perfil={u.perfil} />
                    </td>
                    <td className="px-3 py-3 text-right sm:px-4">
                      <div className="flex justify-end gap-1.5">
                        <Button type="button" size="sm" variant="outline" onClick={() => abrir(u)} aria-label={`Editar ${u.nome}`}>
                          <Pencil className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Editar</span>
                        </Button>
                        {!souEu(u) &&
                          (u.ativo === false ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => mudarAcesso(u, true)}
                              disabled={acesso.isPending}
                              aria-label={`Reativar o acesso de ${u.nome}`}
                            >
                              <UserCheck className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Reativar</span>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setADesativar(u)}
                              aria-label={`Desativar o acesso de ${u.nome}`}
                            >
                              <UserX className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Desativar</span>
                            </Button>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SecaoConfig>

      <UsuarioDialog open={dialogAberto} onOpenChange={setDialogAberto} usuario={emEdicao} />
      <ConfirmDialog
        open={!!aDesativar}
        onOpenChange={(aberto) => {
          if (!aberto) setADesativar(null)
        }}
        title={`Desativar o acesso de ${aDesativar?.nome ?? ''}?`}
        description="A pessoa sai do painel na hora, em todos os aparelhos. A agenda, as notas e o histórico dela continuam. Você pode reativar depois."
        confirmLabel="Desativar acesso"
        pending={acesso.isPending}
        closeOnConfirm={false}
        onConfirm={() => aDesativar && mudarAcesso(aDesativar, false)}
      />
    </LayoutConfig>
  )
}
