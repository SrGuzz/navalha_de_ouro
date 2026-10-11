import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MapaLocalizacao, mapsDirectionsUrl, mapsEmbedSrc } from './MapaLocalizacao'

const ENDERECO = 'Rua dos Pinheiros, 742 — Pinheiros, São Paulo/SP'

describe('helpers de mapa', () => {
  it('monta a URL do iframe com o endereço codificado', () => {
    const src = mapsEmbedSrc(ENDERECO)
    expect(src).toContain('output=embed')
    expect(src).toContain(encodeURIComponent(ENDERECO))
    // Não pode vazar espaços/acentos crus na querystring.
    expect(src).not.toContain(' ')
  })

  it('com o ponto marcado no painel, o iframe e a rota usam as coordenadas', () => {
    const ponto = { lat: -23.5503898, lng: -46.6339111 }
    expect(mapsEmbedSrc(ENDERECO, ponto)).toBe('https://www.google.com/maps?q=-23.550390%2C-46.633911&z=17&output=embed')
    expect(mapsDirectionsUrl(ENDERECO, ponto)).toBe('https://www.google.com/maps/dir/?api=1&destination=-23.550390%2C-46.633911')
  })

  it('monta a URL de "como chegar" com a rota até a barbearia', () => {
    const url = mapsDirectionsUrl(ENDERECO)
    expect(url).toContain('/maps/dir/?api=1')
    expect(url).toContain(`destination=${encodeURIComponent(ENDERECO)}`)
  })
})

describe('MapaLocalizacao', () => {
  it('renderiza o iframe do endereço configurado', () => {
    render(<MapaLocalizacao endereco={ENDERECO} />)
    const frame = screen.getByTitle(`Mapa — ${ENDERECO}`)
    expect(frame).toHaveAttribute('src', mapsEmbedSrc(ENDERECO))
  })

  it('mostra o espaço reservado quando não há endereço', () => {
    render(<MapaLocalizacao endereco="" />)
    expect(screen.getByText('[ endereço não configurado ]')).toBeInTheDocument()
  })
})
