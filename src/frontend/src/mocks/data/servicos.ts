import type { Servico } from '@/types/domain'

export const servicos: Servico[] = [
  { id: 's1', nome: 'Corte Clássico', duracaoMin: 45, preco: 55, comissaoPct: 45, tipo: 'servico', ativo: true, cobrePorAssinatura: true },
  { id: 's2', nome: 'Corte Degradê', duracaoMin: 45, preco: 65, comissaoPct: 45, tipo: 'servico', ativo: true, cobrePorAssinatura: true },
  { id: 's3', nome: 'Barba Completa', duracaoMin: 30, preco: 45, comissaoPct: 50, tipo: 'servico', ativo: true, cobrePorAssinatura: true },
  { id: 's4', nome: 'Corte + Barba', duracaoMin: 75, preco: 75, comissaoPct: 45, tipo: 'combo', ativo: true, cobrePorAssinatura: true },
  { id: 's5', nome: 'Sobrancelha', duracaoMin: 15, preco: 20, comissaoPct: 50, tipo: 'servico', ativo: true, cobrePorAssinatura: false, contaFidelidade: false },
  { id: 's6', nome: 'Camuflagem de grisalhos', duracaoMin: 40, preco: 60, comissaoPct: 40, tipo: 'servico', ativo: true, cobrePorAssinatura: false },
  { id: 's7', nome: 'Hidratação capilar', duracaoMin: 25, preco: 40, comissaoPct: 40, tipo: 'servico', ativo: false, cobrePorAssinatura: false },
  { id: 's8', nome: 'Combo Pai & Filho', duracaoMin: 90, preco: 99, comissaoPct: 42, tipo: 'combo', ativo: true, cobrePorAssinatura: false },
]
