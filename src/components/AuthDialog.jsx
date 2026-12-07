import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useApp } from '../AppContext.jsx'
import { seedPassword, seedUsers } from '../domain/seed.js'
import { Dialog, ErrorMessage } from './ui.jsx'

function AuthField({ id, label, error, hint, children }) {
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && !error && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
    </div>
  )
}

function AuthForm({ initialMode }) {
  const { login, register, dismissAccounts } = useApp()
  const [mode, setMode] = useState(initialMode)
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [fields, setFields] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const creating = mode === 'register'

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
    setFields((current) => ({ ...current, [field]: '' }))
    setError('')
  }

  function switchMode(next) {
    setMode(next)
    setFields({})
    setError('')
  }

  async function submit(event, override) {
    event?.preventDefault()
    if (busy) return
    const values = override ?? form
    const local = {}
    if (creating && !override && values.name.trim().length < 2) local.name = 'Enter your name.'
    if (!values.email.trim()) local.email = 'Enter your email.'
    if (!values.password) local.password = 'Enter your password.'
    else if (creating && !override && values.password.length < 8) local.password = 'Use at least 8 characters.'
    if (Object.keys(local).length) {
      setFields(local)
      requestAnimationFrame(() => document.getElementById(`auth-${Object.keys(local)[0]}`)?.focus())
      return
    }
    setBusy(true)
    setError('')
    try {
      if (creating && !override) await register(values)
      else await login({ email: values.email, password: values.password })
    } catch (issue) {
      setFields(issue.fields ?? {})
      setError(Object.keys(issue.fields ?? {}).length ? '' : issue.message)
    } finally {
      setBusy(false)
    }
  }

  const describe = (id) => ({
    id: `auth-${id}`,
    'aria-invalid': Boolean(fields[id]),
    'aria-describedby': fields[id] ? `auth-${id}-error` : id === 'password' && creating ? 'auth-password-hint' : undefined,
  })

  return (
    <>
      <div className="auth-tabs" role="tablist" aria-label="Account">
        <button type="button" role="tab" aria-selected={!creating} className={!creating ? 'selected' : ''} onClick={() => switchMode('login')}>Sign in</button>
        <button type="button" role="tab" aria-selected={creating} className={creating ? 'selected' : ''} onClick={() => switchMode('register')}>Create account</button>
      </div>
      <p className="auth-intro">{creating
        ? 'Create an account to post found or lost items and to send claims.'
        : 'Welcome back. Sign in to post items, claim finds, and get notified.'}</p>
      <form className="auth-form" onSubmit={submit} noValidate>
        {creating && (
          <AuthField id="auth-name" label="Full name" error={fields.name}>
            <input className="control" {...describe('name')} autoComplete="name" value={form.name} maxLength={60}
              onChange={(event) => update('name', event.target.value)} />
          </AuthField>
        )}
        <AuthField id="auth-email" label="Email" error={fields.email}>
          <input className="control" type="email" {...describe('email')} autoComplete="email" value={form.email}
            placeholder="netid@illinois.edu" onChange={(event) => update('email', event.target.value)} />
        </AuthField>
        <AuthField id="auth-password" label="Password" error={fields.password} hint={creating ? 'At least 8 characters.' : undefined}>
          <span className="password-input">
            <input className="control" type={showPassword ? 'text' : 'password'} {...describe('password')}
              autoComplete={creating ? 'new-password' : 'current-password'} value={form.password}
              onChange={(event) => update('password', event.target.value)} />
            <button type="button" className="icon-button" aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>
        </AuthField>
        <ErrorMessage>{error}</ErrorMessage>
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" disabled={busy} onClick={dismissAccounts}>Cancel</button>
          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}
          </button>
        </div>
      </form>
      {!creating && (
        <div className="demo-accounts">
          <p>Trying it out? Sign in as a sample student:</p>
          <div className="demo-account-buttons">
            {seedUsers.map((person) => (
              <button key={person.id} type="button" className="button button-secondary" disabled={busy}
                onClick={() => submit(null, { email: person.email, password: seedPassword })}>
                {person.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

export function AuthDialog() {
  const { signIn, dismissAccounts } = useApp()
  if (!signIn) return null
  const initialMode = signIn.mode === 'register' ? 'register' : 'login'
  return (
    <Dialog title={signIn.resume ? 'Sign in to continue' : 'Your account'} onClose={dismissAccounts}>
      <AuthForm initialMode={initialMode} />
    </Dialog>
  )
}
