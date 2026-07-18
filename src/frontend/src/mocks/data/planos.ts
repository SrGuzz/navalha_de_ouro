import type { PlanoAssinatura } from '@/types/domain'

export const planos: PlanoAssinatura[] = [
  {
    id: 'p1',
    nome: 'Plano Barba',
    precoMensal: 79,
    ciclo: 'mensal',
    servicosIncluidos: [{ servicoId: 's3', servicoNome: 'Barba Completa', quantidade: 4 }],
    beneficiosExtras: 'Agendamento prioritário',
    assinantesAtivos: 9,
  },
  {
    id: 'p2',
    nome: 'Plano Clube',
    precoMensal: 129,
    ciclo: 'mensal',
    servicosIncluidos: [
      { servicoId: 's2', servicoNome: 'Corte (Clássico ou Degradê)', quantidade: 4 },
      { servicoId: 's3', servicoNome: 'Barba Completa', quantidade: 2 },
      { servicoId: 's5', servicoNome: 'Sobrancelha', quantidade: 'ilimitado' },
    ],
    beneficiosExtras: '10% off em produtos · agendamento prioritário',
    assinantesAtivos: 24,
  },
  {
    id: 'p3',
    nome: 'Plano Premium',
    precoMensal: 199,
    ciclo: 'mensal',
    servicosIncluidos: [
      { servicoId: 's2', servicoNome: 'Corte (Clássico ou Degradê)', quantidade: 'ilimitado' },
      { servicoId: 's3', servicoNome: 'Barba Completa', quantidade: 4 },
      { servicoId: 's7', servicoNome: 'Hidratação capilar', quantidade: 1 },
    ],
    beneficiosExtras: '15% off em produtos',
    assinantesAtivos: 8,
  },
]
