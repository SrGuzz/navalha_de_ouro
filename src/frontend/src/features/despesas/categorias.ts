/** Categorias de despesa (mesmos ids do backend, em Despesa::CATEGORIAS). */
export const CATEGORIAS = [
  { id: 'aluguel', nome: 'Aluguel e condomínio' },
  { id: 'contas', nome: 'Água, luz e internet' },
  { id: 'pessoal', nome: 'Salários e pró-labore' },
  { id: 'produtos', nome: 'Produtos para revenda' },
  { id: 'insumos', nome: 'Insumos e limpeza' },
  { id: 'equipamentos', nome: 'Equipamentos e manutenção' },
  { id: 'marketing', nome: 'Marketing e divulgação' },
  { id: 'impostos', nome: 'Impostos e alvarás' },
  { id: 'taxas', nome: 'Taxas de cartão e banco' },
  { id: 'sistemas', nome: 'Sistemas e assinaturas' },
  { id: 'outros', nome: 'Outros' },
] as const

export type CategoriaDespesa = (typeof CATEGORIAS)[number]['id']

export const FORMAS = [
  { id: 'pix', nome: 'PIX' },
  { id: 'dinheiro', nome: 'Dinheiro' },
  { id: 'cartao', nome: 'Cartão' },
  { id: 'boleto', nome: 'Boleto' },
  { id: 'transferencia', nome: 'Transferência' },
  { id: 'debito', nome: 'Débito automático' },
] as const

export type FormaDespesa = (typeof FORMAS)[number]['id']

export const nomeCategoria = (id: string) => CATEGORIAS.find((c) => c.id === id)?.nome ?? id
export const nomeForma = (id: string | null | undefined) => (id ? (FORMAS.find((f) => f.id === id)?.nome ?? id) : '—')

/** Valor digitado: "1.234,50", "320,5" ou "320.5" → número (NaN se não for um valor). */
export function lerValor(texto: string): number {
  const limpo = texto.trim()
  return Number(limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo)
}
