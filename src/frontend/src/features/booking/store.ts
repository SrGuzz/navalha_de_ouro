import { create } from 'zustand'
import type { FormaPagamento } from '@/types/domain'

interface BookingState {
  step: 1 | 2 | 3 | 4
  servicoId?: string
  barbeiroId?: string
  dia?: string
  horario?: string
  formaPagamento?: FormaPagamento
  simularAssinante: boolean
  agendamentoCriadoId?: string
  setStep: (step: 1 | 2 | 3 | 4) => void
  setServico: (id: string) => void
  setBarbeiro: (id: string) => void
  setDia: (dia: string) => void
  setHorario: (horario: string) => void
  setFormaPagamento: (f: FormaPagamento) => void
  toggleAssinante: () => void
  setAgendamentoCriadoId: (id: string) => void
  reset: () => void
}

const initial = {
  step: 1 as const,
  servicoId: undefined,
  barbeiroId: undefined,
  dia: undefined,
  horario: undefined,
  formaPagamento: undefined,
  simularAssinante: false,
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
  toggleAssinante: () => set((s) => ({ simularAssinante: !s.simularAssinante })),
  setAgendamentoCriadoId: (agendamentoCriadoId) => set({ agendamentoCriadoId }),
  reset: () => set(initial),
}))

export const DEMO_CLIENTE_ID = 'c1'
