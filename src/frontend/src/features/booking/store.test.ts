import { beforeEach, describe, expect, it } from 'vitest'
import { useBookingStore } from './store'

describe('booking wizard store', () => {
  beforeEach(() => {
    useBookingStore.getState().reset()
  })

  it('starts on step 1 with nothing selected', () => {
    const s = useBookingStore.getState()
    expect(s.step).toBe(1)
    expect(s.servicoId).toBeUndefined()
  })

  it('advances through steps as the user picks options', () => {
    const { setServico, setStep, setBarbeiro } = useBookingStore.getState()
    setServico('s2')
    setStep(2)
    setBarbeiro('b1')
    setStep(3)
    const s = useBookingStore.getState()
    expect(s.step).toBe(3)
    expect(s.servicoId).toBe('s2')
    expect(s.barbeiroId).toBe('b1')
  })

  it('clears the chosen time when the day changes', () => {
    const { setDia, setHorario } = useBookingStore.getState()
    setDia('2026-07-07')
    setHorario('09:00')
    expect(useBookingStore.getState().horario).toBe('09:00')
    setDia('2026-07-08')
    expect(useBookingStore.getState().horario).toBeUndefined()
    expect(useBookingStore.getState().dia).toBe('2026-07-08')
  })

  it('starts rescheduling at the date/time step and keeps the original id', () => {
    useBookingStore.getState().iniciarReagendamento({
      id: 'a1',
      servicoId: 's1',
      barbeiroId: 'b1',
      dia: '2026-07-08',
    })

    expect(useBookingStore.getState()).toMatchObject({
      step: 3,
      reagendamentoId: 'a1',
      servicoId: 's1',
      barbeiroId: 'b1',
      dia: '2026-07-08',
      horario: undefined,
    })
  })
})
