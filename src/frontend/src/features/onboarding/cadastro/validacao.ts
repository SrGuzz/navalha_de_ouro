import { ApiError, mensagemErro } from '@/lib/http'
import { telefoneDigitos, telefoneValido } from '@/lib/phone'

/**
 * Regras do cadastro de barbearia, uma por campo, com mensagens específicas.
 * Espelham (ou endurecem) a validação do backend — que continua sendo a fonte
 * de verdade e revalida tudo no envio.
 */

export type CampoCadastro =
  | 'nome'
  | 'email'
  | 'telefone'
  | 'password'
  | 'confirm'
  | 'barbeariaNome'
  | 'subdomain'
  | 'plano'
  | 'codigoEmail'
  | 'codigo'
  | 'documento'
  | 'aceite'

export const NOME_MAX = 120
export const SUBDOMINIO_MIN = 3
export const SUBDOMINIO_MAX = 60
export const SENHA_MIN = 8
export const CODIGO_TAMANHO = 6

export function validarNome(valor: string): string | null {
  const nome = valor.trim()
  if (!nome) return 'Informe seu nome.'
  if (nome.length < 3) return 'O nome precisa ter ao menos 3 letras.'
  if (nome.length > NOME_MAX) return `Use no máximo ${NOME_MAX} caracteres.`
  if (!/^[\p{L}][\p{L}\s'.-]*$/u.test(nome)) return 'Use apenas letras no nome.'
  return null
}

const EMAIL_LOCAL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/
const EMAIL_DOMINIO = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/

export function validarEmail(valor: string): string | null {
  const email = valor.trim()
  if (!email) return 'Informe seu e-mail.'
  if (/\s/.test(email)) return 'O e-mail não pode ter espaços.'
  if (email.length > NOME_MAX) return `Use no máximo ${NOME_MAX} caracteres.`
  const partes = email.split('@')
  if (partes.length !== 2) return partes.length < 2 ? 'Falta o "@" no e-mail.' : 'Use apenas um "@" no e-mail.'
  const [local, dominio] = partes
  if (!local) return 'Falta a parte antes do "@".'
  if (!EMAIL_LOCAL.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return 'A parte antes do "@" tem caracteres inválidos.'
  }
  if (!dominio) return 'Complete o domínio depois do "@" (ex.: gmail.com).'
  if (!dominio.includes('.')) return 'Falta o final do domínio (ex.: .com).'
  if (!EMAIL_DOMINIO.test(dominio)) return 'O domínio do e-mail parece inválido.'
  return null
}

const DOMINIOS_COMUNS = [
  'gmail.com',
  'hotmail.com',
  'hotmail.com.br',
  'outlook.com',
  'outlook.com.br',
  'live.com',
  'yahoo.com',
  'yahoo.com.br',
  'icloud.com',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
]

function distancia(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
  }
  return d[a.length][b.length]
}

/** "joao@gmial.com" → "joao@gmail.com". Só sugere para domínios comuns e erros pequenos. */
export function sugestaoEmail(valor: string): string | null {
  const email = valor.trim().toLowerCase()
  const arroba = email.lastIndexOf('@')
  if (arroba < 1) return null
  const local = email.slice(0, arroba)
  const dominio = email.slice(arroba + 1)
  if (dominio.length < 4 || DOMINIOS_COMUNS.includes(dominio)) return null
  // "maria@hotmail" → "maria@hotmail.com"
  const semFinal = DOMINIOS_COMUNS.find((comum) => comum.startsWith(`${dominio}.`))
  if (semFinal) return `${local}@${semFinal}`

  let melhor: { dominio: string; dist: number } | null = null
  for (const comum of DOMINIOS_COMUNS) {
    const dist = distancia(dominio, comum)
    if (dist > 0 && dist <= 2 && (!melhor || dist < melhor.dist)) melhor = { dominio: comum, dist }
  }
  return melhor ? `${local}@${melhor.dominio}` : null
}

export function validarTelefone(valor: string): string | null {
  const digitos = telefoneDigitos(valor)
  if (!digitos) return 'Informe seu telefone com DDD.'
  if (digitos.length < 10) return 'Número incompleto: informe DDD + número.'
  if (telefoneValido(valor)) return null
  if (/^(\d)\1+$/.test(digitos)) return 'Número inválido.'
  if (digitos.length === 11 && digitos[2] !== '9') return 'Celular precisa começar com 9 depois do DDD.'
  return 'Confira o DDD e o número.'
}

export interface ForcaSenha {
  /** 0 (vazia) a 4 (forte). */
  nivel: 0 | 1 | 2 | 3 | 4
  rotulo: string
  requisitos: Array<{ chave: string; texto: string; ok: boolean; obrigatorio: boolean }>
}

export function forcaSenha(senha: string): ForcaSenha {
  const requisitos = [
    { chave: 'tamanho', texto: `${SENHA_MIN} caracteres ou mais`, ok: senha.length >= SENHA_MIN, obrigatorio: true },
    { chave: 'letra', texto: 'Uma letra', ok: /\p{L}/u.test(senha), obrigatorio: true },
    { chave: 'numero', texto: 'Um número', ok: /\d/.test(senha), obrigatorio: true },
    {
      chave: 'extra',
      texto: 'Maiúscula ou símbolo (recomendado)',
      ok: /[A-Z]/.test(senha) || /[^\p{L}\d]/u.test(senha),
      obrigatorio: false,
    },
  ]
  if (!senha) return { nivel: 0, rotulo: '', requisitos }
  const pontos = requisitos.filter((r) => r.ok).length + (senha.length >= 12 ? 1 : 0)
  const obrigatoriosOk = requisitos.every((r) => !r.obrigatorio || r.ok)
  const nivel = (!obrigatoriosOk ? 1 : pontos >= 5 ? 4 : pontos >= 4 ? 3 : 2) as ForcaSenha['nivel']
  const rotulo = ['', 'Fraca', 'Razoável', 'Boa', 'Forte'][nivel]
  return { nivel, rotulo, requisitos }
}

export function validarSenha(senha: string): string | null {
  if (!senha) return 'Crie uma senha.'
  if (senha.length < SENHA_MIN) return `A senha precisa ter ao menos ${SENHA_MIN} caracteres.`
  if (!/\p{L}/u.test(senha) || !/\d/.test(senha)) return 'Use letras e números na senha.'
  return null
}

export function validarConfirmacao(senha: string, confirmacao: string): string | null {
  if (!confirmacao) return 'Repita a senha.'
  if (senha !== confirmacao) return 'As senhas não conferem.'
  return null
}

export function validarNomeBarbearia(valor: string): string | null {
  const nome = valor.trim()
  if (!nome) return 'Informe o nome da barbearia.'
  if (nome.length < 3) return 'O nome precisa ter ao menos 3 caracteres.'
  if (nome.length > NOME_MAX) return `Use no máximo ${NOME_MAX} caracteres.`
  return null
}

/** Formato do subdomínio (a disponibilidade é checada no servidor). */
export function validarSubdominio(valor: string): string | null {
  if (!valor) return 'Escolha o endereço da sua barbearia.'
  if (valor.length < SUBDOMINIO_MIN) return `Use ao menos ${SUBDOMINIO_MIN} caracteres.`
  if (valor.length > SUBDOMINIO_MAX) return `Use no máximo ${SUBDOMINIO_MAX} caracteres.`
  if (valor.startsWith('-') || valor.endsWith('-')) return 'Não pode começar nem terminar com hífen.'
  if (!/^[a-z0-9-]+$/.test(valor)) return 'Use apenas letras minúsculas, números e hífen.'
  return null
}

/** Mantém só o que um subdomínio aceita enquanto a pessoa digita. */
export function limparSubdominio(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, SUBDOMINIO_MAX)
}

/** Sugestão de subdomínio a partir do nome: "Barbearia do João" → "barbearia-do-joao". */
export function subdominioDoNome(nome: string): string {
  return limparSubdominio(nome.trim()).replace(/^-+|-+$/g, '')
}

/** Alternativas quando o endereço escolhido já existe. */
export function alternativasSubdominio(base: string): string[] {
  const limpo = base.replace(/-+$/, '')
  if (limpo.length < SUBDOMINIO_MIN) return []
  const opcoes = [limpo.includes('barbearia') ? `${limpo}-oficial` : `${limpo}-barbearia`, `${limpo}-barber`, `${limpo}2`]
  return opcoes.filter((o) => o.length <= SUBDOMINIO_MAX)
}

export function mensagemSubdominio(reason: string | null): string {
  if (reason === 'reserved') return 'Este endereço é reservado pelo sistema. Escolha outro.'
  if (reason === 'taken') return 'Este endereço já está em uso por outra barbearia.'
  return 'Endereço inválido: use letras minúsculas, números e hífen.'
}

const CAMPO_DO_SERVIDOR: Record<string, CampoCadastro> = {
  'owner.nome': 'nome',
  'owner.email': 'email',
  'owner.telefone': 'telefone',
  'owner.password': 'password',
  'owner.password_confirmation': 'confirm',
  'barbearia.nome': 'barbeariaNome',
  'barbearia.subdomain': 'subdomain',
  saasPlanId: 'plano',
  verificationToken: 'codigo',
  emailVerificationToken: 'codigoEmail',
  acceptedTerms: 'aceite',
  billingDocument: 'documento',
  termsVersion: 'aceite',
  privacyVersion: 'aceite',
}

/** Erros 422 do Laravel → erros por campo do formulário. */
export function errosDoServidor(erro: unknown): Partial<Record<CampoCadastro, string>> {
  if (!(erro instanceof ApiError) || !erro.errors) return {}
  const mapa: Partial<Record<CampoCadastro, string>> = {}
  for (const [chave, mensagens] of Object.entries(erro.errors)) {
    const campo = CAMPO_DO_SERVIDOR[chave]
    if (campo && mensagens[0] && !mapa[campo]) mapa[campo] = mensagens[0]
  }
  return mapa
}

/** Mensagem curta para erros de API sem campo associado. */
export function mensagemGeral(erro: unknown, padrao: string): string {
  if (erro instanceof ApiError) {
    const primeira = erro.errors ? Object.values(erro.errors)[0]?.[0] : undefined
    if (primeira) return primeira
    // 429 do próprio backend traz o tempo de espera; o do rate limit genérico, não.
    if (erro.status === 429 && erro.message && !/too many|^Erro \d+$/i.test(erro.message)) return erro.message
    return mensagemErro(erro)
  }
  return erro instanceof Error && erro.message ? erro.message : padrao
}
