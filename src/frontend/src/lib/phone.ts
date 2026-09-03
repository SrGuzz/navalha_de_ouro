export const PHONE_MAX_LENGTH = 15

const VALID_AREA_CODES = new Set([
  '11', '12', '13', '14', '15', '16', '17', '18', '19',
  '21', '22', '24', '27', '28',
  '31', '32', '33', '34', '35', '37', '38',
  '41', '42', '43', '44', '45', '46', '47', '48', '49',
  '51', '53', '54', '55',
  '61', '62', '63', '64', '65', '66', '67', '68', '69',
  '71', '73', '74', '75', '77', '79',
  '81', '82', '83', '84', '85', '86', '87', '88', '89',
  '91', '92', '93', '94', '95', '96', '97', '98', '99',
])

/** Extrai o número nacional; aceita também E.164 (+55). */
export function telefoneDigitos(value: string): string {
  const digits = value.replace(/\D/g, '')
  const withoutCountry = digits.startsWith('55') && (value.trim().startsWith('+') || digits.length > 11)
    ? digits.slice(2)
    : digits

  return withoutCountry.slice(0, 11)
}

export function formatarTelefone(value: string): string {
  const digits = telefoneDigitos(value)
  if (!digits) return ''
  if (digits.length <= 2) return `(${digits}`

  const ddd = digits.slice(0, 2)
  const subscriber = digits.slice(2)
  if (subscriber.length <= 4) return `(${ddd}) ${subscriber}`

  const prefixLength = digits.length === 11 ? 5 : 4
  return `(${ddd}) ${subscriber.slice(0, prefixLength)}-${subscriber.slice(prefixLength)}`
}

export function telefoneValido(value: string): boolean {
  const digits = telefoneDigitos(value)
  if (![10, 11].includes(digits.length) || /^(\d)\1+$/.test(digits)) return false
  if (!VALID_AREA_CODES.has(digits.slice(0, 2))) return false

  const firstSubscriberDigit = digits[2]
  return digits.length === 11
    ? firstSubscriberDigit === '9'
    : ['2', '3', '4', '5'].includes(firstSubscriberDigit)
}
