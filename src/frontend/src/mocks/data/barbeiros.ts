import { rotuloEscala } from '@/lib/expediente'
import type { Barbeiro } from '@/types/domain'

// Espelha o BarbeiroSeeder. Dias: 0 = domingo … 6 = sábado. O rótulo `horario`
// é derivado da escala, como no backend, para não divergir do que é validado.
interface Raw {
  id: string
  nome: string
  iniciais: string
  cor: string
  especialidades: string
  notaMedia: number
  avaliacoes: number
  dias: number[]
  inicio: number
  fim: number
}

const RAW: Raw[] = [
  { id: 'b1', nome: 'Rafael Torres', iniciais: 'RT', cor: '#C9A227', especialidades: 'Degradê · Navalhado', notaMedia: 4.9, avaliacoes: 124, dias: [2, 3, 4, 5, 6], inicio: 540, fim: 1140 },
  { id: 'b2', nome: 'Diego Nunes', iniciais: 'DN', cor: '#5B8DEF', especialidades: 'Barba · Toalha quente', notaMedia: 4.8, avaliacoes: 98, dias: [1, 2, 3, 4, 5], inicio: 480, fim: 1080 },
  { id: 'b3', nome: 'Caio Martins', iniciais: 'CM', cor: '#3FA96F', especialidades: 'Corte clássico · Infantil', notaMedia: 4.7, avaliacoes: 86, dias: [2, 3, 4, 5, 6], inicio: 600, fim: 1200 },
  { id: 'b4', nome: 'André Luz', iniciais: 'AL', cor: '#B36AE2', especialidades: 'Colorimetria · Camuflagem', notaMedia: 4.9, avaliacoes: 77, dias: [3, 4, 5, 6], inicio: 540, fim: 1140 },
]

export const barbeiros: Barbeiro[] = RAW.map((b) => ({
  id: b.id,
  nome: b.nome,
  iniciais: b.iniciais,
  cor: b.cor,
  especialidades: b.especialidades,
  notaMedia: b.notaMedia,
  avaliacoes: b.avaliacoes,
  diasTrabalho: b.dias,
  inicioMin: b.inicio,
  fimMin: b.fim,
  horario: rotuloEscala(b.dias, b.inicio, b.fim),
  ativo: true,
}))
