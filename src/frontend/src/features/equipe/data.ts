export interface ComissaoBarbeiro {
  barbeiroId: string
  nome: string
  atendimentos: number
  avulso: number
  assinatura: number
  percentual: number
  total: number
}

export const comissoes: ComissaoBarbeiro[] = [
  { barbeiroId: 'b1', nome: 'Rafael Torres', atendimentos: 96, avulso: 4820, assinatura: 3610, percentual: 45, total: 3794 },
  { barbeiroId: 'b2', nome: 'Diego Nunes', atendimentos: 84, avulso: 3940, assinatura: 2480, percentual: 50, total: 3210 },
  { barbeiroId: 'b3', nome: 'Caio Martins', atendimentos: 78, avulso: 3485, assinatura: 2130, percentual: 45, total: 2527 },
  { barbeiroId: 'b4', nome: 'André Luz', atendimentos: 71, avulso: 4210, assinatura: 1760, percentual: 45, total: 2687 },
]
