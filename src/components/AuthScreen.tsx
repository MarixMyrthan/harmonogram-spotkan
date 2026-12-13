import { FormEvent, useState } from 'react'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { Handshake, KeyRound, LogIn, UserPlus } from 'lucide-react'
import { isValidPin, memberCodeToEmail, normalizeMemberCode, normalizePin } from '../lib/auth'
import { supabase } from '../lib/supabase'

type Mode = 'login' | 'activate'

interface ActivationResponse {
  memberCode?: string
  error?: string
}

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('login')
  const [memberCode, setMemberCode] = useState('')
  const [activationCode, setActivationCode] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const switchMode = (next: Mode) => {
    setMode(next)
    setMessage(null)
    setPin('')
    setConfirmPin('')
  }

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault()
    setMessage(null)

    const normalizedCode = normalizeMemberCode(memberCode)
    if (!normalizedCode || !isValidPin(pin)) {
      setMessage('Wpisz kod uczestnika i 6-cyfrowy PIN.')
      return
    }

    setBusy(true)
    try {
      const { error } = await supabase.auth.signInWithPassword({
      email: memberCodeToEmail(normalizedCode),
      password: pin,
    })
      if (error) setMessage(error.code === 'invalid_credentials' ? 'Nieprawidłowy kod uczestnika lub PIN.' : 'Nie udało się zalogować. Spróbuj ponownie.')
    } catch {
      setMessage('Nie udało się zapisać sesji lub połączyć z serwerem. Spróbuj ponownie.')
    } finally { setBusy(false) }
  }

  const handleActivation = async (event: FormEvent) => {
    event.preventDefault()
    setMessage(null)

    if (!activationCode.trim() || displayName.trim().length < 2) {
      setMessage('Wpisz kod aktywacyjny i nazwę wyświetlaną.')
      return
    }
    if (!isValidPin(pin)) {
      setMessage('PIN musi składać się dokładnie z 6 cyfr.')
      return
    }
    if (pin !== confirmPin) {
      setMessage('Wpisane PIN-y nie są takie same.')
      return
    }

    setBusy(true)
    const { data, error } = await supabase.functions.invoke<ActivationResponse>('activate-member', {
      body: {
        activationCode: activationCode.trim().toUpperCase(),
        displayName: displayName.trim(),
        pin,
      },
    })

    if (error || !data?.memberCode) {
      let errorMessage = data?.error

      if (error instanceof FunctionsHttpError) {
        try {
          const payload = await error.context.json() as ActivationResponse
          errorMessage = payload.error
        } catch {
          // Gdy odpowiedź nie zawiera JSON, pokażemy komunikat ogólny.
        }
      }

      console.error('Activation error:', error)
      setBusy(false)
      setMessage(errorMessage || 'Nie udało się aktywować konta. Sprawdź kod i spróbuj ponownie.')
      return
    }

    sessionStorage.setItem('new-member-code', data.memberCode)
    const signInResult = await supabase.auth.signInWithPassword({
      email: memberCodeToEmail(data.memberCode),
      password: pin,
    })
    setBusy(false)

    if (signInResult.error) {
      setMode('login')
      setMemberCode(data.memberCode)
      setMessage(`Konto utworzone. Twój kod uczestnika to ${data.memberCode}. Zaloguj się ustawionym PIN-em.`)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="brand-icon"><Handshake size={34} /></div>
        <h1 id="auth-title">Harmonogram spotkań</h1>
        <p className="auth-lead">Zaznacz dni, które Ci pasują, i znajdź najlepszy termin dla całej grupy.</p>

        <div className="segmented" role="tablist" aria-label="Rodzaj logowania">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => switchMode('login')}>
            <LogIn size={17} /> Logowanie
          </button>
          <button type="button" className={mode === 'activate' ? 'active' : ''} onClick={() => switchMode('activate')}>
            <UserPlus size={17} /> Pierwsze wejście
          </button>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="form-stack">
            <label>
              Kod uczestnika
              <input
                value={memberCode}
                onChange={(event) => setMemberCode(event.target.value.toUpperCase())}
                placeholder="np. OSOBA-1A2B3C4D"
                autoComplete="username"
                spellCheck={false}
              />
            </label>
            <label>
              PIN
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={pin}
                onChange={(event) => setPin(normalizePin(event.target.value))}
                placeholder="6 cyfr"
                autoComplete="current-password"
              />
            </label>
            {message && <p className="form-message" role="alert">{message}</p>}
            <button className="primary-button" disabled={busy}>
              <KeyRound size={18} /> {busy ? 'Logowanie…' : 'Zaloguj się'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleActivation} className="form-stack">
            <label>
              Jednorazowy kod aktywacyjny
              <input
                value={activationCode}
                onChange={(event) => setActivationCode(event.target.value.toUpperCase())}
                placeholder="AKTYWUJ-…"
                autoComplete="one-time-code"
                spellCheck={false}
              />
            </label>
            <label>
              Twoja nazwa
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="np. Patyl"
                maxLength={40}
                autoComplete="nickname"
              />
            </label>
            <label>
              Ustaw PIN
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={pin}
                onChange={(event) => setPin(normalizePin(event.target.value))}
                placeholder="6 cyfr"
                autoComplete="new-password"
              />
            </label>
            <label>
              Powtórz PIN
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={confirmPin}
                onChange={(event) => setConfirmPin(normalizePin(event.target.value))}
                placeholder="6 cyfr"
                autoComplete="new-password"
              />
            </label>
            {message && <p className="form-message" role="alert">{message}</p>}
            <button className="primary-button" disabled={busy}>
              <UserPlus size={18} /> {busy ? 'Aktywowanie…' : 'Aktywuj konto'}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}
