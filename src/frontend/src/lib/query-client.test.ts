import { afterEach, describe, expect, it, vi } from 'vitest'
import { MutationObserver } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from './http'
import { queryClient } from './query-client'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

function falhar(erro: unknown, meta?: Record<string, unknown>) {
  const obs = new MutationObserver(queryClient, { mutationFn: () => Promise.reject(erro), meta })
  return obs.mutate().catch(() => undefined)
}

describe('aviso global de erro das ações', () => {
  afterEach(() => vi.clearAllMocks())

  it('mostra a mensagem traduzida, nunca o texto cru do servidor', async () => {
    await falhar(new ApiError(500, 'Server Error'))
    expect(toast.error).toHaveBeenCalledWith('Serviço temporariamente indisponível. Tente novamente em instantes.')

    await falhar(new ApiError(429, 'Too Many Attempts.'))
    expect(toast.error).toHaveBeenLastCalledWith('Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.')
  })

  it('não repete o aviso quando a tela já mostra o erro', async () => {
    await falhar(new ApiError(422, 'Escolha o cliente.'), { erroTratado: true })
    expect(toast.error).not.toHaveBeenCalled()
  })
})
