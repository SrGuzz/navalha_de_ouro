export interface HorarioDia {
  dia: string
  faixa: string
  aberto: boolean
}

export const horariosIniciais: HorarioDia[] = [
  { dia: 'Segunda', faixa: 'Fechado', aberto: false },
  { dia: 'Terça', faixa: '8h — 20h', aberto: true },
  { dia: 'Quarta', faixa: '8h — 20h', aberto: true },
  { dia: 'Quinta', faixa: '8h — 20h', aberto: true },
  { dia: 'Sexta', faixa: '8h — 20h', aberto: true },
  { dia: 'Sábado', faixa: '8h — 18h', aberto: true },
  { dia: 'Domingo', faixa: 'Fechado', aberto: false },
]

export const usuariosIniciais = [
  { nome: 'Ricardo Amaral', email: 'ricardo@navalhadeouro.com.br', perfil: 'Dono / Admin' },
  { nome: 'Paula Siqueira', email: 'paula@navalhadeouro.com.br', perfil: 'Gerente' },
  { nome: 'Camila Duarte', email: 'camila@navalhadeouro.com.br', perfil: 'Recepcionista' },
  { nome: 'Rafael Torres', email: 'rafael@navalhadeouro.com.br', perfil: 'Barbeiro' },
  { nome: 'Diego Nunes', email: 'diego@navalhadeouro.com.br', perfil: 'Barbeiro' },
  { nome: 'André Luz', email: 'andre@navalhadeouro.com.br', perfil: 'Barbeiro' },
]

export const PERFIL_STYLE: Record<string, string> = {
  'Dono / Admin': 'bg-gold-soft text-gold',
  Gerente: 'bg-blue/12 text-blue',
  Barbeiro: 'bg-surface-3 text-muted-foreground',
  Recepcionista: 'bg-green/12 text-green-soft',
}
