import { create } from 'zustand'
import type { FormaPagamento } from '@/types/domain'

interface BookingState {
  step: 1 | 2 | 3 | 4
  reagendamentoId?: string
  servicoId?: string
  barbeiroId?: string
  dia?: string
  horario?: string
  formaPagamento?: FormaPagamento
  agendamentoCriadoId?: string
  setStep: (step: 1 | 2 | 3 | 4) => void
  setServico: (id: string) => void
  setBarbeiro: (id: string) => void
  setDia: (dia: string) => void
  setHorario: (horario: string) => void
  setFormaPagamento: (f: FormaPagamento) => void
  setAgendamentoCriadoId: (id: string) => void
  iniciarReagendamento: (dados: {
    id: string
    servicoId: string
    barbeiroId: string
    dia: string
  }) => void
  reset: () => void
}

const initial = {
  step: 1 as const,
  reagendamentoId: undefined,
  servicoId: undefined,
  barbeiroId: undefined,
  dia: undefined,
  horario: undefined,
  formaPagamento: undefined,
  agendamentoCriadoId: undefined,
}

export const useBookingStore = create<BookingState>((set) => ({
  ...initial,
  setStep: (step) => set({ step }),
  setServico: (servicoId) => set({ servicoId }),
  setBarbeiro: (barbeiroId) => set({ barbeiroId }),
  setDia: (dia) => set({ dia, horario: undefined }),
  setHorario: (horario) => set({ horario }),
  setFormaPagamento: (formaPagamento) => set({ formaPagamento }),
  setAgendamentoCriadoId: (agendamentoCriadoId) => set({ agendamentoCriadoId }),
  iniciarReagendamento: ({ id, servicoId, barbeiroId, dia }) => set({
    ...initial,
    step: 3,
    reagendamentoId: id,
    servicoId,
    barbeiroId,
    dia,
    // Obriga a escolha consciente de um novo horário. O horário atual continua
    // ocupado na grade até o PATCH ser confirmado, como deve ser.
    horario: undefined,
  }),
  reset: () => set(initial),
}))
