// Staff can sign in with a simple ID set by the Owner (e.g. "ali") instead of an email.
// Supabase Auth needs an email-shaped login, so an ID is stored as <id>@staff.wanadvertising.com.
// That address never receives mail: the Owner creates accounts with email confirmation off and resets
// passwords in Settings › Users. A real email still works too.

export const LOGIN_ID_DOMAIN = 'staff.wanadvertising.com'

/** "Ali" -> "ali@staff.wanadvertising.com"; an email is kept as typed (lower case). */
export function toLoginEmail(idOrEmail: string): string {
  const v = idOrEmail.trim().toLowerCase()
  return v.includes('@') ? v : `${v}@${LOGIN_ID_DOMAIN}`
}

/** What to show people: the ID for ID accounts, the email otherwise. */
export function loginLabel(email: string): string {
  const suffix = `@${LOGIN_ID_DOMAIN}`
  return email.toLowerCase().endsWith(suffix) ? email.slice(0, -suffix.length) : email
}

export const isIdLogin = (email: string) => email.toLowerCase().endsWith(`@${LOGIN_ID_DOMAIN}`)

/** Error message, or null when the ID or email can be used. */
export function checkLoginId(idOrEmail: string): string | null {
  const v = idOrEmail.trim().toLowerCase()
  if (v.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'Email address is not valid'
  return /^[a-z0-9][a-z0-9._-]{2,29}$/.test(v) ? null : 'ID must be 3 to 30 characters: letters, numbers, dot, dash or underscore, no spaces'
}
