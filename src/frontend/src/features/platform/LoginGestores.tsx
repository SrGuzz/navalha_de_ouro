import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPost, mensagemErro } from '@/lib/http'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { QueryError } from '@/components/shared/QueryError'
import type { OrganizationDetail } from './api'

interface LocalUser {
  id: string; nome: string; email: string; perfil: string | null; ativo: boolean
  elegivel: boolean; motivo: string | null; gestorId: string | null; vinculoId: string | null
}
interface Binding {
  id: string; tenantId: string; tenantNome: string; userId: string; nome: string; email: string; perfil: string | null
  ativo: boolean; elegivel: boolean; motivo: string | null; evidencia: string; concedidoPor: string | number | null
  concedidoEm: string; revogadoEm: string | null; revogadoPor: string | number | null
}
interface Manager {
  id: string; nome: string; vinculos: Binding[]
  sessoes: { id: string; expiraEm: string; revogadoEm: string | null; motivo: string | null }[]
}

/** AW Code associates existing accounts only after checking administrative evidence. */
export function LoginGestores({ org }: { org: OrganizationDetail }) {
  const qc = useQueryClient()
  const base = `/api/platform/organizations/${org.id}/login-gestores`
  const key = ['platform', 'login-gestores', org.id]
  const gestores = useQuery({ queryKey: key, queryFn: () => apiGet<{gestores: Manager[]}>(base) })
  const [nome, setNome] = useState('')
  const [gestorId, setGestorId] = useState('')
  const [tenantId, setTenantId] = useState('')
  const [userId, setUserId] = useState('')
  const [evidencia, setEvidencia] = useState('')
  const [comprovado, setComprovado] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [revogar, setRevogar] = useState<{gestor: Manager; binding: Binding} | null>(null)
  const users = useQuery({
    queryKey: [...key, 'usuarios', tenantId], enabled: !!tenantId,
    queryFn: () => apiGet<{usuarios: LocalUser[]}>(`${base}/usuarios?tenantId=${encodeURIComponent(tenantId)}`),
  })
  const selected = users.data?.usuarios.find((u) => u.id === userId)
  const manager = gestores.data?.gestores.find((g) => g.id === gestorId)
  const ready = !!manager && !!selected?.elegivel && !selected.gestorId && evidencia.trim().length >= 10 && comprovado
  function refresh() {
    void qc.invalidateQueries({queryKey: key})
  }
  const create = useMutation({
    mutationFn: () => apiPost<Manager>(base, { nome: nome.trim() }),
    onSuccess: (g) => { setNome(''); setGestorId(g.id); refresh() }, meta: {erroTratado: true},
  })
  const bind = useMutation({
    mutationFn: () => apiPost<Binding>(`${base}/${gestorId}/vinculos`, { tenantId, userId, evidencia: evidencia.trim() }),
    onSuccess: () => { setConfirmando(false); setUserId(''); setEvidencia(''); setComprovado(false); refresh() }, meta: {erroTratado: true},
  })
  const revoke = useMutation({
    mutationFn: (item: {gestor: Manager; binding: Binding}) => apiDelete(`${base}/${item.gestor.id}/vinculos/${item.binding.id}`),
    onSuccess: () => { setRevogar(null); refresh() }, meta: {erroTratado: true},
  })
  const selectStyle = 'h-9 w-full rounded-md border border-border bg-surface-1 px-2 text-sm'
  return (
    <section aria-labelledby="login-gestores-titulo" className="mt-4 space-y-4 rounded-xl border border-border bg-surface-2 p-4">
      <h2 id="login-gestores-titulo" className="font-semibold">Acesso dos gestores entre unidades</h2>
      <p className="text-sm text-muted-foreground">Vincule contas locais existentes da mesma pessoa após conferir a comprovação administrativa. O perfil de cada unidade continua valendo. E-mails iguais não comprovam identidade.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (nome.trim().length >= 3 && !create.isPending) create.mutate() }}>
        <label className="text-sm">Nome do gestor<Input aria-label="Nome do gestor" maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} /></label>
        <Button type="submit" disabled={nome.trim().length < 3 || create.isPending}>Cadastrar gestor</Button>
      </form>
      {create.isError && <p role="alert">{mensagemErro(create.error)}</p>}
      {gestores.isError ? <QueryError error={gestores.error} onRetry={() => gestores.refetch()} /> : gestores.isPending ? <p role="status">Carregando gestores…</p> : <>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-sm">Gestor<select aria-label="Gestor" className={selectStyle} value={gestorId} onChange={(e) => { setGestorId(e.target.value); setUserId(''); setComprovado(false) }}><option value="">Selecione</option>{gestores.data?.gestores.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}</select></label>
          <label className="text-sm">Unidade<select aria-label="Unidade do vínculo" className={selectStyle} value={tenantId} onChange={(e) => { setTenantId(e.target.value); setUserId(''); setComprovado(false) }}><option value="">Selecione</option>{org.unidadesLista.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></label>
          <label className="text-sm">Conta existente<select aria-label="Conta existente" className={selectStyle} value={userId} disabled={!tenantId || users.isFetching || users.isError} onChange={(e) => { setUserId(e.target.value); setComprovado(false) }}><option value="">Selecione</option>{users.data?.usuarios.map((u) => <option key={u.id} value={u.id} disabled={!u.elegivel || !!u.gestorId}>{u.nome} · {u.email} · {u.perfil ?? 'Sem perfil'}{u.gestorId ? ' · Já vinculada' : !u.elegivel ? ` · ${u.motivo ?? 'Inelegível'}` : ''}</option>)}</select></label>
        </div>
        {users.isError && <p role="alert">{mensagemErro(users.error)}</p>}
        {users.data?.usuarios.filter((u) => !u.elegivel).map((u) => <p key={u.id} className="text-xs text-muted-foreground">{u.nome}: {u.motivo ?? 'Conta inelegível para a troca.'}</p>)}
        <label className="block text-sm">Comprovação administrativa<textarea aria-label="Comprovação administrativa" className={`${selectStyle} h-20`} maxLength={2000} value={evidencia} onChange={(e) => setEvidencia(e.target.value)} placeholder="Referência da autorização e como a identidade foi conferida. Não inclua senhas nem documentos sensíveis." /></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={comprovado} onChange={(e) => setComprovado(e.target.checked)} />Conferi que esta conta pertence ao gestor selecionado e tenho autorização para vinculá-la.</label>
        <Button disabled={!ready || bind.isPending} onClick={() => { bind.reset(); setConfirmando(true) }}>Revisar vínculo</Button>
        <p className="text-xs text-muted-foreground">A concessão e a revogação ficam na auditoria. Revogar encerra os acessos derivados pertinentes; uma nova concessão exige nova comprovação.</p>
        <div className="space-y-3">
          {gestores.data?.gestores.map((g) => <article key={g.id} className="rounded-lg border border-border p-3">
            <h3 className="font-semibold">{g.nome}</h3>
            {g.vinculos.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma conta vinculada.</p>}
            {g.vinculos.map((b) => <div key={b.id} className="mt-2 flex flex-wrap items-start justify-between gap-2 text-sm">
              <div><p>{b.tenantNome} · {b.nome} · {b.email} · {b.perfil ?? 'Sem perfil'}</p><p className="text-xs text-muted-foreground">{b.revogadoEm ? `Revogado em ${b.revogadoEm} por ${b.revogadoPor ?? 'AW Code'}` : b.elegivel ? 'Vínculo ativo' : `Indisponível: ${b.motivo ?? 'Conta inelegível'}`} · Concedido em {b.concedidoEm} por {b.concedidoPor ?? 'AW Code'}</p><p className="text-xs text-muted-foreground">Comprovação: {b.evidencia}</p></div>
              {!b.revogadoEm && <Button size="sm" variant="outline" onClick={() => { revoke.reset(); setRevogar({gestor: g, binding: b}) }}>Revogar vínculo</Button>}
            </div>)}
            {g.sessoes.length > 0 && <details className="mt-2 text-xs"><summary>Histórico dos acessos entre unidades</summary>{g.sessoes.map((s) => <p key={s.id}>Expira em {s.expiraEm} · {s.revogadoEm ? `Encerrado em ${s.revogadoEm}: ${s.motivo ?? 'Revogado'}` : 'Ativo até a expiração ou revogação'}</p>)}</details>}
          </article>)}
        </div>
      </>}
      <ConfirmDialog open={confirmando} onOpenChange={setConfirmando} title="Vincular esta conta ao gestor?" description={`${selected?.nome ?? ''} (${selected?.email ?? ''}), perfil ${selected?.perfil ?? ''}, passará a compor os acessos de ${manager?.nome ?? ''}.`} confirmLabel="Confirmar vínculo" destructive={false} pending={bind.isPending} closeOnConfirm={false} onConfirm={() => { if (ready) bind.mutate() }}>
        <p className="text-sm">Comprovação: {evidencia}</p>{bind.isError && <p role="alert">{mensagemErro(bind.error)}</p>}
      </ConfirmDialog>
      <ConfirmDialog open={!!revogar} onOpenChange={(open) => { if (!open) setRevogar(null) }} title="Revogar vínculo?" description={`O acesso de ${revogar?.binding.nome ?? ''} em ${revogar?.binding.tenantNome ?? ''} deixará de permitir a troca entre unidades. Os acessos derivados pertinentes serão encerrados.`} confirmLabel="Revogar vínculo" pending={revoke.isPending} closeOnConfirm={false} onConfirm={() => { if (revogar) revoke.mutate(revogar) }}>
        {revoke.isError && <p role="alert">{mensagemErro(revoke.error)}</p>}
      </ConfirmDialog>
    </section>
  )
}
