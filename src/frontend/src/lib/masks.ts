/** Máscara progressiva de CNPJ: 00.000.000/0000-00 (até 14 dígitos). */
export function maskCnpj(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 14)
  const partes = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8), d.slice(8, 12), d.slice(12, 14)]

  let out = partes[0]
  if (partes[1]) out += '.' + partes[1]
  if (partes[2]) out += '.' + partes[2]
  if (partes[3]) out += '/' + partes[3]
  if (partes[4]) out += '-' + partes[4]
  return out
}

/** Comprimento máximo do CNPJ formatado (18 caracteres). */
export const CNPJ_MAX_LENGTH = 18
