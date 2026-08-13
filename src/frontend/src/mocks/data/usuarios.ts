import type { Usuario } from '@/types/domain'

// Espelha o UserSeeder do backend (mesmos e-mails, perfis e vínculos).
export const usuarios: Usuario[] = [
  { id: '1', nome: 'Ricardo Amaral', email: 'ricardo@navalhadeouro.com.br', perfil: 'dono' },
  { id: '2', nome: 'Paula Siqueira', email: 'paula@navalhadeouro.com.br', perfil: 'gerente' },
  { id: '3', nome: 'Camila Duarte', email: 'camila@navalhadeouro.com.br', perfil: 'recepcao' },
  { id: '4', nome: 'Rafael Torres', email: 'rafael@navalhadeouro.com.br', perfil: 'barbeiro', barbeiroId: 'b1' },
  { id: '5', nome: 'Diego Nunes', email: 'diego@navalhadeouro.com.br', perfil: 'barbeiro', barbeiroId: 'b2' },
  { id: '6', nome: 'André Luz', email: 'andre@navalhadeouro.com.br', perfil: 'barbeiro', barbeiroId: 'b4' },
]
