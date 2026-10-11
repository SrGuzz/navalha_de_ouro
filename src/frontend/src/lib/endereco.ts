/** Endereço da barbearia em partes (o mesmo formato de /api/barbearia.enderecoDetalhado). */
export interface EnderecoDetalhado {
  cep: string
  logradouro: string
  numero: string
  complemento: string | null
  bairro: string
  cidade: string
  uf: string
}

/** Ponto exato marcado no mapa do painel (mesmo formato de /api/barbearia.localizacao). */
export interface Coordenadas {
  lat: number
  lng: number
}

/** "lat,lng" com 6 casas: o Google Maps marca exatamente esse ponto. */
export function coordenadasTexto(c: Coordenadas): string {
  return `${c.lat.toFixed(6)},${c.lng.toFixed(6)}`
}

export function mesmoPonto(a: Coordenadas | null | undefined, b: Coordenadas | null | undefined): boolean {
  if (!a || !b) return !a && !b
  return coordenadasTexto(a) === coordenadasTexto(b)
}

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]

export const ENDERECO_VAZIO: EnderecoDetalhado = {
  cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '',
}

/** Máscara progressiva de CEP: 00000-000. */
export function maskCep(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 8)
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}

const preenchido = (v: string | null | undefined) => !!v && v.trim() !== ''

/** Nenhuma parte preenchida (o dono não informou endereço). */
export function enderecoVazio(e: EnderecoDetalhado): boolean {
  return !Object.values(e).some((v) => preenchido(v))
}

/** O que falta para salvar (mesmas regras do servidor). */
export function errosDoEndereco(e: EnderecoDetalhado): Partial<Record<keyof EnderecoDetalhado, string>> {
  const erros: Partial<Record<keyof EnderecoDetalhado, string>> = {}
  if (e.cep.replace(/\D/g, '').length !== 8) erros.cep = 'Informe o CEP com 8 números.'
  if (!preenchido(e.logradouro)) erros.logradouro = 'Informe a rua.'
  if (!preenchido(e.numero)) erros.numero = 'Informe o número (ou S/N).'
  if (!preenchido(e.bairro)) erros.bairro = 'Informe o bairro.'
  if (!preenchido(e.cidade)) erros.cidade = 'Informe a cidade.'
  if (!UFS.includes(e.uf)) erros.uf = 'Escolha o estado (UF).'
  return erros
}

/**
 * Endereço para localizar no mapa e na rota: sem o complemento ("sala 4",
 * "fundos"), que atrapalha o Google Maps a achar o lugar.
 */
export function enderecoParaMapa(e: EnderecoDetalhado): string {
  const rua = [e.logradouro.trim(), e.numero.trim()].filter(Boolean).join(', ')
  const cidade = [e.cidade.trim(), e.uf.trim()].filter(Boolean).join(' - ')
  const local = [e.bairro.trim(), cidade].filter(Boolean).join(', ')
  return [[rua, local].filter(Boolean).join(' - '), maskCep(e.cep)].filter(Boolean).join(', ')
}

/** Endereço do mapa da barbearia: as partes quando existem, senão o texto livre de antes. */
export function enderecoDoMapa(barbearia?: { endereco?: string | null; enderecoDetalhado?: EnderecoDetalhado | null }): string {
  if (barbearia?.enderecoDetalhado) return enderecoParaMapa(barbearia.enderecoDetalhado)
  return barbearia?.endereco?.trim() ?? ''
}
