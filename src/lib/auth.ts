export function normalizeMemberCode(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '')
}

export function memberCodeToEmail(value: string): string {
  const normalized = normalizeMemberCode(value).toLowerCase()
  return `${normalized}@members.invalid`
}

export function normalizePin(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6)
}

export function isValidPin(value: string): boolean {
  return /^\d{6}$/.test(value)
}

// An activation can succeed even if its automatic sign-in fails.
export function activationCodeForAccount(code: string | null, email?: string): string | null {
  return code && memberCodeToEmail(code) === email?.toLowerCase() ? code : null
}
