import type { Barbearia } from '@/types/domain'

// Espelha o BarbeariaSeeder / Expediente::horariosPadrao do backend.
// Índice = dia da semana (0 = domingo).
export const barbearia: Barbearia = {
  id: 'unidade-pinheiros',
  nome: 'Barbearia Navalha de Ouro',
  cnpj: '23.481.902/0001-77',
  whatsapp: '(11) 97430-8821',
  endereco: 'Rua dos Pinheiros, 742 - Pinheiros, São Paulo - SP, 05422-001',
  enderecoDetalhado: {
    cep: '05422-001', logradouro: 'Rua dos Pinheiros', numero: '742', complemento: null,
    bairro: 'Pinheiros', cidade: 'São Paulo', uf: 'SP',
  },
  localizacao: null,
  fidelidade: { ativa: true, meta: 10 },
  regras: {
    allowNoPreference: true,
    allowReschedule: true,
    allowCancellation: true,
    cancellationLimitHours: 2,
    cancelamentoTardio: 'bloquear',
    whatsappAtivo: false,
  },
  pronto: true,
  horarios: [
    { aberto: false, inicioMin: 480, fimMin: 1200 }, // domingo
    { aberto: false, inicioMin: 480, fimMin: 1200 }, // segunda
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // terça
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // quarta
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // quinta
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // sexta
    { aberto: true, inicioMin: 480, fimMin: 1080 }, // sábado
  ],
}
