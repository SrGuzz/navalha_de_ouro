export interface PontoFaturamento {
  dia: number
  avulso: number
  assinaturas: number
}

export function gerarSerieFaturamento(): PontoFaturamento[] {
  const pontos: PontoFaturamento[] = []
  let seed = 7
  for (let i = 0; i < 30; i++) {
    seed = (seed * 16807) % 2147483647
    const fimDeSemana = i % 7 === 5 || i % 7 === 6 ? 1.5 : 1
    pontos.push({
      dia: i,
      avulso: Math.round(900 + (seed % 700) * fimDeSemana * 0.9 + i * 8),
      assinaturas: Math.round(410 + (i % 7) * 6),
    })
  }
  return pontos
}

export const topServicos = [
  { nome: 'Corte Degradê', qtd: 184, pct: 100 },
  { nome: 'Corte + Barba', qtd: 142, pct: 77 },
  { nome: 'Corte Clássico', qtd: 118, pct: 64 },
  { nome: 'Barba Completa', qtd: 96, pct: 52 },
  { nome: 'Camuflagem de grisalhos', qtd: 41, pct: 22 },
]

export const kpis = [
  { label: 'Faturamento do mês', val: 'R$ 48.230', delta: '↑ 12% vs. junho', tone: 'positive' as const },
  { label: 'MRR (assinaturas)', val: 'R$ 12.470', delta: '↑ 6 novos assinantes', tone: 'positive' as const, valueTone: 'gold' as const },
  { label: 'Agendamentos hoje', val: '26', delta: '4 horários livres', tone: 'neutral' as const },
  { label: 'Ocupação da agenda', val: '82%', delta: '↑ 5 p.p. na semana', tone: 'positive' as const },
  { label: 'Taxa de no-show', val: '4,2%', delta: '↓ 1,1 p.p. com sinal PIX', tone: 'positive' as const },
  { label: 'Ticket médio', val: 'R$ 78', delta: '→ estável', tone: 'neutral' as const },
]

export const alertas = [
  {
    dot: 'bg-red',
    titulo: 'Estoque baixo — 3 produtos',
    desc: 'Pomada Modeladora, Óleo de Barba e Lâminas abaixo do mínimo.',
    path: '/admin/estoque',
  },
  {
    dot: 'bg-amber',
    titulo: '2 assinaturas inadimplentes',
    desc: 'Cobrança de Carlos Menezes e Fábio Lopes falhou há 5 dias.',
    path: '/admin/assinaturas',
  },
  {
    dot: 'bg-blue',
    titulo: 'Comissões de junho a fechar',
    desc: 'R$ 14.380 em comissões aguardando fechamento do período.',
    path: '/admin/equipe',
  },
]
