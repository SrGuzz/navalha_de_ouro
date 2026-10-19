import {useState} from 'react'
import {toast} from 'sonner'
import {Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle} from '@/components/ui/dialog'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useBarbeiros} from '@/features/catalogo/api'
import {useMembershipBenefit} from '@/features/assinaturas/api'
import {mensagemErro} from '@/lib/http'
import {formatMinutesToTime} from '@/lib/format'
import {useAuthStore} from '@/store/auth-store'
import type {Agendamento} from '@/types/domain'
import {useUpdateAgendamento} from './api'

/** A mudança ocupa o mesmo agendamento e é revalidada atomicamente no servidor. */
export function RescheduleAppointmentDialog({agendamento, onClose}: {agendamento: Agendamento; onClose: () => void}) {
  const [data, setData] = useState(agendamento.data)
  const [horario, setHorario] = useState(formatMinutesToTime(agendamento.inicioMin))
  const [barbeiroId, setBarbeiroId] = useState(agendamento.barbeiroId)
  const [erro, setErro] = useState<string | null>(null)
  const admin = useAuthStore((s) => s.admin)
  const profissionais = useBarbeiros()
  const atualizar = useUpdateAgendamento({erroTratado: true})
  const [hora, minuto] = horario.split(':').map(Number)
  const inicioMin = hora * 60 + minuto
  const peloPlano = agendamento.assinante && agendamento.formaPagamento === 'plano'
  const beneficio = useMembershipBenefit(peloPlano ? agendamento.servicoId : undefined, data, agendamento.clienteId, Number.isFinite(inicioMin) ? inicioMin : undefined, barbeiroId, agendamento.duracaoMin, agendamento.id)
  const apenasProprio = admin?.perfil === 'barbeiro'
  const opcoes = (profissionais.data ?? []).filter((p) => p.ativo && (!apenasProprio || p.id === admin?.barbeiroId))
  const verificando = peloPlano && (beneficio.isPending || beneficio.isFetching)
  const coberto = !peloPlano || (!verificando && !beneficio.isError && beneficio.data?.canUse === true)
  const saldoProfissional = beneficio.data?.professionals?.find((p) => p.barberId === barbeiroId)
  const profissionalValido = opcoes.some((p) => p.id === barbeiroId)
  function salvar(e: React.FormEvent) {
    e.preventDefault()
    if (!data || !horario || !profissionalValido || !coberto || atualizar.isPending) return
    setErro(null)
    atualizar.mutate({id: agendamento.id, patch: {barbeiroId, data, inicioMin}}, {
      onSuccess: () => {toast.success('Agendamento remarcado'); onClose()},
      onError: (error) => {setErro(mensagemErro(error)); if (peloPlano) void beneficio.refetch()},
    })
  }
  return <Dialog open onOpenChange={(open) => {if (!open && !atualizar.isPending) onClose()}}>
    <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[480px]">
      <DialogHeader><DialogTitle>Reagendar atendimento</DialogTitle></DialogHeader>
      <form onSubmit={salvar} className="min-w-0 space-y-4">
        <p className="text-sm">{agendamento.clienteNome} — {agendamento.servicoNome}</p>
        <label className="block text-sm">Profissional do atendimento
          <select aria-label="Profissional do atendimento" value={barbeiroId} onChange={(e) => {setBarbeiroId(e.target.value); setErro(null)}} disabled={profissionais.isLoading || profissionais.isError || atualizar.isPending} className="mt-1 w-full min-w-0 rounded-md border border-border bg-background p-2">
            {!profissionalValido && <option value="">Selecione um profissional ativo</option>}
            {opcoes.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
        </label>
        {profissionais.isLoading && <p role="status" className="text-sm">Carregando profissionais…</p>}
        {profissionais.isError && <p role="alert" className="text-sm">Não foi possível carregar os profissionais. <button type="button" className="underline" onClick={() => {void profissionais.refetch()}}>Tentar novamente</button></p>}
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="min-w-0 text-sm">Data<Input aria-label="Data do reagendamento" type="date" value={data} onChange={(e) => {setData(e.target.value); setErro(null)}} required /></label>
          <label className="min-w-0 text-sm">Horário<Input aria-label="Horário do reagendamento" type="time" value={horario} onChange={(e) => {setHorario(e.target.value); setErro(null)}} required /></label>
        </div>
        <p className="text-xs text-muted-foreground">A disponibilidade será conferida ao salvar. Se houver conflito, o agendamento atual será mantido.</p>
        {peloPlano && <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
          {verificando ? <p role="status">Verificando cobertura e cota deste profissional…</p> : beneficio.isError ? <p role="alert">Não foi possível verificar o benefício. <button type="button" className="underline" onClick={() => {void beneficio.refetch()}}>Tentar novamente</button></p> : coberto ? <><p>Incluído no plano. Saldo do serviço por ciclo: {beneficio.data?.remaining ?? 'ilimitado'}.</p>{saldoProfissional && <p>Disponível com {saldoProfissional.barberName}: {saldoProfissional.remaining ?? 'ilimitado'}.</p>}</> : <p role="alert">{beneficio.data?.message ?? 'O plano não cobre este profissional ou horário.'}</p>}
          <p className="text-xs text-muted-foreground">O próprio atendimento é descontado da consulta. Reagendar transfere uma utilização, sem cobrar outro serviço. Esta ação mantém o pagamento pelo plano.</p>
        </div>}
        {erro && <p role="alert" className="text-sm text-red-soft">{erro}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={atualizar.isPending} onClick={onClose}>Voltar</Button><Button type="submit" disabled={!data || !horario || !profissionalValido || !coberto || atualizar.isPending}>Salvar reagendamento</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
