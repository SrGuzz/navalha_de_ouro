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
    expect(s.simularAssinante).toBe(false)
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

  it('toggles the simulated-subscriber flag', () => {
    const { toggleAssinante } = useBookingStore.getState()
    expect(useBookingStore.getState().simularAssinante).toBe(false)
    toggleAssinante()
    expect(useBookingStore.getState().simularAssinante).toBe(true)
  })
})
