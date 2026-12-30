// Sign-in for the online version. People and passwords come from EKSENA_USERS: "ana:long password, ben:another one".
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const DAYS = 30
export function openAuth(home, setting) {
  const users = new Map(setting.split(',').map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.indexOf(':'), name = x.slice(0, i).trim().toLowerCase(), password = x.slice(i + 1).trim()
    if (i < 1 || !/^[a-z0-9][a-z0-9-]{0,30}$/.test(name)) throw new Error('EKSENA_USERS must look like "name:password, name:password". Names use letters, digits and hyphens.')
    if (password.length < 10) throw new Error(`The password of "${name}" must have at least 10 characters.`)
    return [name, password]
  }))
  if (!users.size) throw new Error('EKSENA_USERS is empty.')
  const file = path.join(home, '.secret')
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 })
  const secret = fs.readFileSync(file, 'utf8').trim()
  const hash = s => crypto.createHash('sha256').update(s).digest()
  // Signed with the password too, so changing it signs that person out everywhere.
  const sign = (name, until) => crypto.createHmac('sha256', secret).update(`${name}.${until}.${users.get(name)}`).digest('hex')
  const same = (a, b) => crypto.timingSafeEqual(hash(a), hash(b))
  const tries = new Map() // failed sign-ins: address -> times
  const recent = who => { const t = (tries.get(who) || []).filter(x => Date.now() - x < 15 * 60e3); if (t.length) tries.set(who, t); else tries.delete(who); return t }
  return {
    names: [...users.keys()],
    login(name, password, address) {
      name = String(name || '').trim().toLowerCase()
      if (recent(address).length >= 10 || recent('*').length >= 200) throw new Error('Too many tries. Wait 15 minutes.')
      if (!same(String(password || ''), users.get(name) ?? crypto.randomBytes(16).toString('hex'))) { for (const k of [address, '*']) tries.set(k, [...recent(k), Date.now()]); throw new Error('That name and password do not match.') }
      const until = Date.now() + DAYS * 864e5
      return `eksena=${name}.${until}.${sign(name, until)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86400}`
    },
    who(cookie = '') {
      const [name, until, sig] = (/(?:^|;\s*)eksena=([^;]+)/.exec(cookie)?.[1] || '').split('.')
      return sig && users.has(name) && +until > Date.now() && same(sig, sign(name, until)) ? name : null
    },
  }
}
