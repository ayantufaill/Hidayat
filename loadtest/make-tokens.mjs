// Make access tokens for loadtest/lms-load.js.
//
// Staging (normal use): signs in test student accounts and prints their
// access tokens. Accounts file: JSON array of { "email": "...", "password": "..." }.
//   SUPABASE_URL=... ANON_KEY=... node loadtest/make-tokens.mjs accounts.json > loadtest/tokens.json
//
// Local test database only: signs tokens directly with a test JWT secret.
//   JWT_SECRET=... node loadtest/make-tokens.mjs --sign <user-id> [<user-id> ...]
//
// Refuses hidayat.pk. tokens.json is git-ignored; never commit it.

import { readFileSync } from 'node:fs'
import { createHmac } from 'node:crypto'

const TOKEN_HOURS = 6

function b64url(input) {
  return Buffer.from(input).toString('base64url')
}

function sign(userId, secret) {
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64url(JSON.stringify({
    sub: userId, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + TOKEN_HOURS * 3600,
  }))
  const sig = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')
  return `${header}.${payload}.${sig}`
}

async function signIn(url, anonKey, { email, password }) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!res.ok) throw new Error(`Sign-in failed for ${email}: HTTP ${res.status}`)
  return (await res.json()).access_token
}

async function main() {
  const args = process.argv.slice(2)
  if (args[0] === '--sign') {
    const secret = process.env.JWT_SECRET
    if (!secret) throw new Error('Set JWT_SECRET (local test database only)')
    return args.slice(1).map((id) => sign(id, secret))
  }

  const url = (process.env.SUPABASE_URL || '').replace(/\/$/, '')
  const anonKey = process.env.ANON_KEY
  if (!url || !anonKey || !args[0]) {
    throw new Error('Usage: SUPABASE_URL=... ANON_KEY=... node loadtest/make-tokens.mjs accounts.json')
  }
  if (/hidayat\.pk/i.test(url)) throw new Error('Refusing to use the live hidayat.pk servers. Use staging.')
  const accounts = JSON.parse(readFileSync(args[0], 'utf8'))
  const tokens = []
  for (const account of accounts) tokens.push(await signIn(url, anonKey, account))
  return tokens
}

main()
  .then((tokens) => process.stdout.write(JSON.stringify(tokens) + '\n'))
  .catch((err) => {
    process.stderr.write(`${err.message}\n`)
    process.exit(1)
  })
