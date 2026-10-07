/**
 * CPF/CNPJ do responsável pela cobrança. Só UX: o backend revalida (o Asaas
 * só emite cobrança com documento válido).
 */

export function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, '')
}

function cpfValido(cpf: string): boolean {
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false
  for (let t = 9; t < 11; t++) {
    let soma = 0
    for (let i = 0; i < t; i++) soma += Number(cpf[i]) * (t + 1 - i)
    const digito = ((soma * 10) % 11) % 10
    if (digito !== Number(cpf[t])) return false
  }
  return true
}

function cnpjValido(cnpj: string): boolean {
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false
  for (const t of [12, 13]) {
    const pesos = t === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let soma = 0
    for (let i = 0; i < t; i++) soma += Number(cnpj[i]) * pesos[i]
    const resto = soma % 11
    const digito = resto < 2 ? 0 : 11 - resto
    if (digito !== Number(cnpj[t])) return false
  }
  return true
}

export function documentoValido(valor: string): boolean {
  const d = somenteDigitos(valor)
  return d.length === 14 ? cnpjValido(d) : cpfValido(d)
}

/** Máscara progressiva: CPF até 11 dígitos, CNPJ a partir do 12º. */
export function formatarDocumento(valor: string): string {
  const d = somenteDigitos(valor).slice(0, 14)
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2')
  }
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2')
}

export function validarDocumento(valor: string): string | null {
  const d = somenteDigitos(valor)
  if (!d) return 'Informe o CPF ou CNPJ do responsável.'
  if (d.length !== 11 && d.length !== 14) return 'Digite os 11 dígitos do CPF ou os 14 do CNPJ.'
  return documentoValido(d) ? null : 'CPF ou CNPJ inválido. Confira os números.'
}

export function formatarCep(valor: string): string {
  const d = somenteDigitos(valor).slice(0, 8)
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}
