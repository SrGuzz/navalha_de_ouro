import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { useServicos } from '@/features/catalogo/api'
import { useUpdateAgendamento } from '@/features/agenda/api'
import { formatarDiaLongo } from './days'
import { useBookingStore } from './store'

export function PixPage() {
  const navigate = useNavigate()
  const { data: servicos = [] } = useServicos()
  const { servicoId, dia, horario, agendamentoCriadoId } = useBookingStore()
  const atualizar = useUpdateAgendamento()
  const [segundos, setSegundos] = useState(899)

  const servico = servicos.find((s) => s.id === servicoId)

  useEffect(() => {
    if (segundos <= 0) return
    const t = setTimeout(() => setSegundos((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [segundos])

  const min = Math.floor(segundos / 60)
  const seg = String(segundos % 60).padStart(2, '0')

  function copiarCodigo() {
    navigator.clipboard?.writeText('00020126580014br.gov.bcb.pix0136a1f4-navalha520400005303986540575.00')
    toast.success('Código PIX copiado')
  }

  function simularPagamento() {
    if (!agendamentoCriadoId) {
      navigate('/agendar/sucesso')
      return
    }
    atualizar.mutate(
      { id: agendamentoCriadoId, patch: { pago: true, status: 'confirmado' } },
      { onSuccess: () => navigate('/agendar/sucesso') },
    )
  }

  return (
    <div className="flex flex-col items-center p-5 pb-10 text-center">
      <div className="mb-5.5 flex w-full items-center gap-3 text-left">
        <button
          onClick={() => navigate('/agendar')}
          className="flex size-8.5 items-center justify-center rounded-lg border border-border text-foreground/80"
        >
          ←
        </button>
        <div className="text-[15px] font-bold">Pagamento via PIX</div>
      </div>

      <div className="text-2xl font-extrabold text-ink">R$ {servico?.preco},00</div>
      <div className="mt-1 text-[12.5px] text-muted-foreground">
        {servico?.nome} · {dia && formatarDiaLongo(dia)} {horario}
      </div>

      <div className="my-6 rounded-2xl bg-white p-3.5">
        <div className="flex size-47.5 items-center justify-center bg-[repeating-linear-gradient(0deg,#111_0_6px,#fff_6px_12px),repeating-linear-gradient(90deg,#111_0_6px,#fff_6px_12px)] [background-blend-mode:screen]">
          <div className="rounded bg-white p-1.5 font-mono text-[8px] text-[#666]">[ QR PIX ]</div>
        </div>
      </div>

      <div className="flex w-full items-center gap-2 rounded-xl border border-[#2a2a2a] bg-surface-2 p-3">
        <div className="flex-1 truncate text-left font-mono text-[10.5px] text-muted-foreground">
          00020126580014br.gov.bcb.pix0136a1f4…navalha520400005303986540575.00
        </div>
        <button onClick={copiarCodigo} className="flex-none rounded-md bg-gold px-3 py-1.5 text-xs font-bold text-primary-foreground">
          Copiar
        </button>
      </div>

      <div className="mt-5 flex flex-col items-center gap-1.5">
        <div className={`text-3xl font-extrabold tabular-nums ${segundos < 120 ? 'text-red' : 'text-ink'}`}>
          {min}:{seg}
        </div>
        <div className="max-w-65 text-[12.5px] leading-relaxed text-muted-foreground">
          Seu horário está <b className="text-foreground/90">reservado até o fim do tempo</b>. Após o pagamento, a
          confirmação é automática.
        </div>
      </div>

      <button
        onClick={simularPagamento}
        className="mt-6.5 w-full rounded-xl border border-dashed border-[#33333a] p-3 text-xs text-muted-2 hover:border-green hover:text-green-soft"
      >
        ▸ simular pagamento confirmado (demo)
      </button>
    </div>
  )
}
