/**
 * CPF: máscara de exibição e validação (dígitos verificadores). Espelha a regra
 * do backend (App\Rules\Cpf) — o Asaas exige CPF válido do pagador para PIX.
 */

/** Só os 11 dígitos. */
export function cpfDigitos(valor: string): string {
  return (valor ?? '').replace(/\D/g, '').slice(0, 11)
}

/** Aplica a máscara 000.000.000-00 conforme o usuário digita. */
export function formatarCpf(valor: string): string {
  const d = cpfDigitos(valor)
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4')
}

/** Valida formato + dígitos verificadores. */
export function cpfValido(valor: string): boolean {
  const cpf = cpfDigitos(valor)
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false

  for (let t = 9; t < 11; t++) {
    let soma = 0
    for (let i = 0; i < t; i++) soma += Number(cpf[i]) * (t + 1 - i)
    const resto = (soma * 10) % 11
    const digito = resto === 10 ? 0 : resto
    if (digito !== Number(cpf[t])) return false
  }

  return true
}
