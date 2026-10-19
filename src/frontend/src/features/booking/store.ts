import { create } from 'zustand'
import type { FormaPagamento } from '@/types/domain'

interface BookingState {
  step: 1 | 2 | 3 | 4
  reagendamentoId?: string
  reagendamentoUsaPlano?: boolean
  servicoId?: string
  /** Serviços adicionais no mesmo horário (ex.: barba junto do corte). */
  adicionais: string[]
  barbeiroId?: string
  dia?: string
  horario?: string
  formaPagamento?: FormaPagamento
  agendamentoCriadoId?: string
  setStep: (step: 1 | 2 | 3 | 4) => void
  setServico: (id: string) => void
  toggleAdicional: (id: string) => void
  setBarbeiro: (id: string) => void
  setDia: (dia: string) => void
  setHorario: (horario: string) => void
  setFormaPagamento: (f: FormaPagamento) => void
  setAgendamentoCriadoId: (id: string) => void
  iniciarReagendamento: (dados: {
    id: string
    servicoId: string
    adicionais?: string[]
    barbeiroId: string
    dia: string
    usaPlano?: boolean
  }) => void
  /** Volta à tela do PIX de um agendamento já reservado (Meus agendamentos). */
  retomarPagamento: (dados: {
    id: string
    servicoId: string
    adicionais?: string[]
    barbeiroId: string
    dia: string
    horario: string
  }) => void
  reset: () => void
}

const initial = {
  step: 1 as const,
  reagendamentoId: undefined,
  reagendamentoUsaPlano: undefined,
  servicoId: undefined,
  adicionais: [] as string[],
  barbeiroId: undefined,
  dia: undefined,
  horario: undefined,
  formaPagamento: undefined,
  agendamentoCriadoId: undefined,
}

export const useBookingStore = create<BookingState>((set) => ({
  ...initial,
  setStep: (step) => set({ step }),
  // Trocar o serviço principal recomeça a escolha dos adicionais.
  setServico: (servicoId) => set((s) => (s.servicoId === servicoId ? {} : { servicoId, adicionais: [] })),
  toggleAdicional: (id) =>
    set((s) => ({ adicionais: s.adicionais.includes(id) ? s.adicionais.filter((a) => a !== id) : [...s.adicionais, id] })),
  setBarbeiro: (barbeiroId) => set({ barbeiroId }),
  setDia: (dia) => set({ dia, horario: undefined }),
  setHorario: (horario) => set({ horario }),
  setFormaPagamento: (formaPagamento) => set({ formaPagamento }),
  setAgendamentoCriadoId: (agendamentoCriadoId) => set({ agendamentoCriadoId }),
  iniciarReagendamento: ({ id, servicoId, adicionais = [], barbeiroId, dia, usaPlano }) => set({
    ...initial,
    step: 3,
    reagendamentoId: id,
    reagendamentoUsaPlano: usaPlano,
    servicoId,
    adicionais,
    barbeiroId,
    dia,
    // Obriga a escolha consciente de um novo horário. O horário atual continua
    // ocupado na grade até o PATCH ser confirmado, como deve ser.
    horario: undefined,
  }),
  retomarPagamento: ({ id, servicoId, adicionais = [], barbeiroId, dia, horario }) => set({
    ...initial,
    step: 4,
    servicoId,
    adicionais,
    barbeiroId,
    dia,
    horario,
    formaPagamento: 'pix',
    agendamentoCriadoId: id,
  }),
  reset: () => set(initial),
}))
