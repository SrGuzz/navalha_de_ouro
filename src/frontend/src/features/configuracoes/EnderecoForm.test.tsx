import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '@/lib/http'
import { ENDERECO_VAZIO, type EnderecoDetalhado } from '@/lib/endereco'
import { EnderecoForm } from './EnderecoForm'
import { LocalizacaoNoMapa } from './LocalizacaoNoMapa'

const h = vi.hoisted(() => ({ buscarCep: vi.fn() }))
vi.mock('./api', () => ({ buscarCep: (cep: string) => h.buscarCep(cep) }))

const SE = { cep: '01001-000', logradouro: 'Praça da Sé', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP' }

// Como na página: os campos e, ao lado, a prévia do mapa com o mesmo endereço.
function Formulario({ inicial = ENDERECO_VAZIO }: { inicial?: EnderecoDetalhado }) {
  const [valor, setValor] = useState(inicial)
  return (
    <>
      <EnderecoForm valor={valor} onChange={setValor} />
      <LocalizacaoNoMapa endereco={valor} />
    </>
  )
}

describe('EnderecoForm — CEP pelo ViaCEP, edição manual e prévia no mapa', () => {
  afterEach(() => vi.clearAllMocks())

  it('CEP encontrado preenche rua, bairro, cidade e UF; o número vem em seguida e o mapa aparece', async () => {
    h.buscarCep.mockResolvedValue(SE)
    const user = userEvent.setup()
    render(<Formulario />)

    await user.type(screen.getByLabelText('CEP'), '01001000')
    expect(h.buscarCep).toHaveBeenCalledWith('01001000')
    expect(await screen.findByText('Endereço encontrado. Confira e informe o número.')).toBeInTheDocument()
    expect(screen.getByLabelText('CEP')).toHaveValue('01001-000')
    expect(screen.getByLabelText('Rua / avenida')).toHaveValue('Praça da Sé')
    expect(screen.getByLabelText('Bairro')).toHaveValue('Sé')
    expect(screen.getByLabelText('Cidade')).toHaveValue('São Paulo')
    expect(screen.getByLabelText('UF')).toHaveValue('SP')
    expect(screen.getByLabelText('Número')).toHaveFocus()

    await user.type(screen.getByLabelText('Número'), '100')
    const mapa = await screen.findByTitle(/^Mapa — Praça da Sé, 100 - Sé, São Paulo - SP, 01001-000$/, undefined, { timeout: 2000 })
    expect(mapa.getAttribute('src')).toContain('output=embed')
    expect(screen.getByRole('link', { name: 'Abrir no Google Maps' }).getAttribute('href')).toContain('/maps/dir/?api=1')
  })

  it('CEP geral da cidade: preenche cidade e UF e pede rua e bairro', async () => {
    h.buscarCep.mockResolvedValue({ cep: '13165-000', logradouro: '', bairro: '', cidade: 'Engenheiro Coelho', uf: 'SP' })
    const user = userEvent.setup()
    render(<Formulario />)

    await user.type(screen.getByLabelText('CEP'), '13165000')
    expect(await screen.findByText('CEP geral da cidade: informe a rua e o bairro.')).toBeInTheDocument()
    expect(screen.getByLabelText('Cidade')).toHaveValue('Engenheiro Coelho')
    expect(screen.getByLabelText('Rua / avenida')).toHaveFocus()
  })

  it('CEP não encontrado avisa e deixa preencher tudo à mão', async () => {
    h.buscarCep.mockRejectedValue(new ApiError(404, 'CEP não encontrado. Confira o número ou preencha o endereço manualmente.'))
    const user = userEvent.setup()
    render(<Formulario />)

    await user.type(screen.getByLabelText('CEP'), '99999999')
    expect(await screen.findByText(/CEP não encontrado/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Rua / avenida'), 'Rua Nova')
    await user.type(screen.getByLabelText('Cidade'), 'Belo Horizonte')
    await user.selectOptions(screen.getByLabelText('UF'), 'MG')
    expect(screen.getByLabelText('Rua / avenida')).toHaveValue('Rua Nova')
    expect(screen.getByLabelText('UF')).toHaveValue('MG')
  })

  it('falha na consulta: mensagem para preencher à mão e "Tentar de novo"', async () => {
    h.buscarCep.mockRejectedValueOnce(new ApiError(503, 'x')).mockResolvedValueOnce(SE)
    const user = userEvent.setup()
    render(<Formulario />)

    await user.type(screen.getByLabelText('CEP'), '01001000')
    expect(await screen.findByText(/Não foi possível consultar o CEP agora/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(screen.getByLabelText('Rua / avenida')).toHaveValue('Praça da Sé'))
    expect(h.buscarCep).toHaveBeenCalledTimes(2)
  })

  it('resposta atrasada de um CEP que já foi trocado não sobrescreve nada', async () => {
    let responderAntigo: ((v: typeof SE) => void) | undefined
    h.buscarCep
      .mockImplementationOnce(() => new Promise((ok) => (responderAntigo = ok)))
      .mockResolvedValueOnce({ cep: '30130-000', logradouro: 'Av. Afonso Pena', bairro: 'Centro', cidade: 'Belo Horizonte', uf: 'MG' })
    const user = userEvent.setup()
    render(<Formulario />)

    await user.type(screen.getByLabelText('CEP'), '01001000')
    await user.clear(screen.getByLabelText('CEP'))
    await user.type(screen.getByLabelText('CEP'), '30130000')
    await waitFor(() => expect(screen.getByLabelText('Cidade')).toHaveValue('Belo Horizonte'))

    responderAntigo?.(SE)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByLabelText('Cidade')).toHaveValue('Belo Horizonte')
  })
})
