import type { Produto } from '@/types/domain'

export const produtos: Produto[] = [
  { id: 'pr1', nome: 'Pomada Modeladora 120g', categoria: 'revenda', quantidade: 3, minimo: 10, custo: 22, venda: 45 },
  { id: 'pr2', nome: 'Óleo de Barba 30ml', categoria: 'revenda', quantidade: 4, minimo: 8, custo: 19, venda: 39 },
  { id: 'pr3', nome: 'Lâminas de barbear (cx 100)', categoria: 'insumo', quantidade: 6, minimo: 20, custo: 38 },
  { id: 'pr4', nome: 'Shampoo anti-queda 250ml', categoria: 'revenda', quantidade: 12, minimo: 6, custo: 26, venda: 52 },
  { id: 'pr5', nome: 'Cerveja artesanal Lager', categoria: 'revenda', quantidade: 24, minimo: 12, custo: 8, venda: 18 },
  { id: 'pr6', nome: 'Talco refrescante', categoria: 'insumo', quantidade: 9, minimo: 5, custo: 11 },
  { id: 'pr7', nome: 'Capa de corte descartável', categoria: 'insumo', quantidade: 150, minimo: 40, custo: 0.9 },
  { id: 'pr8', nome: 'Cera Matte 85g', categoria: 'revenda', quantidade: 7, minimo: 5, custo: 24, venda: 49 },
]
