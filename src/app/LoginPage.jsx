import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { sanitizeReturnTo, rememberReturnTo, consumeReturnTo } from '../lib/returnTo'
import { motion } from 'framer-motion'
import { Mail, Lock, User, Eye, EyeOff } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { FUNCTIONS_BASE_URL, SUPABASE_ANON_KEY } from '../lib/env'
import { Button, Input, Label, cn } from '../shared/ui'

export default function LoginPage() {
  const [isSignUp, setIsSignUp] = useState(false)
  const [showResendVerification, setShowResendVerification] = useState(false)
  const [resendEmail, setResendEmail] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [forgotPasswordLoading, setForgotPasswordLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showSignUpPassword, setShowSignUpPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  // Where to redirect after login (from session guard or deep link).
  // Only same-site paths are accepted. It is also remembered so Google sign-in
  // and email confirmation (which return via /auth/callback) can come back here.
  const requestedReturnTo = sanitizeReturnTo(searchParams.get('returnTo'))
  const returnTo = requestedReturnTo || '/dashboard'
  useEffect(() => {
    if (requestedReturnTo) rememberReturnTo(requestedReturnTo)
  }, [requestedReturnTo])

  async function handleSignIn(e) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    setLoading(true)
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
      if (signInError) setError(signInError.message)
      else {
        consumeReturnTo()
        navigate(returnTo)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function handleForgotPassword(e) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    if (!email) {
      setError('Please enter your email address.')
      return
    }
    setForgotPasswordLoading(true)
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?type=recovery`,
      })
      if (resetError) {
        setError(resetError.message)
      } else {
        setSuccess('If an account exists with this email, a password reset link has been sent.')
        setEmail('')
      }
    } catch (err) {
      setError('An unexpected error occurred. Please try again.')
    } finally {
      setForgotPasswordLoading(false)
    }
  }

  async function handleSignUp(e) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    if (password !== confirmPassword) { setError('Passwords do not match'); return }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return }
    if (!fullName.trim()) { setError('Full name is required'); return }
    setLoading(true)
    try {
      const res = await fetch(`${FUNCTIONS_BASE_URL}/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          email,
          password,
          full_name: fullName.trim(),
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error || 'Signup failed. Please try again.')
        return
      }

      setSuccess('Account created successfully! Please check your email to verify your account.')
      setEmail('')
      setPassword('')
      setConfirmPassword('')
      setFullName('')
    } catch (err) {
      setError(err.message || 'An unexpected error occurred.')
    } finally {
      setLoading(false)
    }
  }

  async function handleGoogleSignIn() {
    setError(null)
    setSuccess(null)
    setGoogleLoading(true)
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      })
      if (oauthError) setError(oauthError.message)
    } catch (err) {
      setError(err.message)
    } finally {
      setGoogleLoading(false)
    }
  }

  function switchMode() {
    setIsSignUp(s => !s)
    setError(null)
    setSuccess(null)
    setShowForgotPassword(false)
    setShowResendVerification(false)
    setPassword('')
    setConfirmPassword('')
  }

  async function handleResendVerification(e) {
    e.preventDefault()
    const targetEmail = isSignUp ? email : resendEmail
    if (!targetEmail) {
      setError('Please enter your email address to resend verification.')
      return
    }

    setError(null)
    setSuccess(null)
    setResending(true)

    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: targetEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      })

      if (resendError) {
        setError(resendError.message)
      } else {
        setSuccess(`Verification email resent to ${targetEmail}. Please check your inbox and spam folder.`)
        setShowResendVerification(false)
      }
    } catch (err) {
      setError('Failed to resend verification email. Please try again.')
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-[#070d0a] flex items-center justify-center p-4 transition-colors duration-200">
      <div className="w-full max-w-md">
        {/* Logo & Institution Name */}
        <div className="text-center mb-8">
          <img
            src="/assets/LOGO_HIDAYAT.png"
            alt="Hidayat"
            className="w-16 h-16 mx-auto mb-3 object-contain"
          />
          <h1 className="font-display text-[28px] font-medium text-neutral-900 dark:text-white">
            Hidayat
          </h1>
          <p className="text-neutral-500 dark:text-neutral-400 text-sm mt-1">Learning Today, Leading Tomorrow</p>
        </div>

        {/* Card with fade-up entrance */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0, 0, 0.2, 1] }}
          className="bg-white dark:bg-[#0f1a14] border border-neutral-200/90 dark:border-[#1a2e23] rounded-2xl p-6 sm:p-8 shadow-xl transition-colors"
        >
          <h2 className="text-xl font-display font-medium text-neutral-900 dark:text-white mb-6">
            {showForgotPassword
              ? 'Reset Password'
              : isSignUp
              ? 'Create Account'
              : 'Sign In'}
          </h2>

          {showForgotPassword ? (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-4 leading-relaxed">
                Enter your email address and we'll send you a link to reset your password.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 dark:text-neutral-500" />
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="Enter your email"
                    className="pl-9 min-h-[44px]"
                  />
                </div>
              </div>

              {/* Error Alert */}
              {error && (
                <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 text-sm" role="alert">
                  {error}
                </div>
              )}

              {/* Success Alert */}
              {success && (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-sm" role="alert">
                  {success}
                </div>
              )}

              <Button
                type="submit"
                loading={forgotPasswordLoading}
                variant="primary"
                size="md"
                className="w-full min-h-[44px]"
              >
                Send Reset Link
              </Button>

              <button
                type="button"
                onClick={() => {
                  setShowForgotPassword(false)
                  setError(null)
                  setSuccess(null)
                  setEmail('')
                }}
                className="w-full text-center text-sm text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 font-medium py-2 mt-2 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          ) : (
            <>
              <form onSubmit={isSignUp ? handleSignUp : handleSignIn} className="space-y-4">
                {isSignUp && (
                  <div className="space-y-1.5">
                    <Label htmlFor="fullName">Full Name</Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 dark:text-neutral-500" />
                      <Input
                        id="fullName"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        required
                        placeholder="Enter your full name"
                        className="pl-9 min-h-[44px]"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 dark:text-neutral-500" />
                    <Input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="Enter your email"
                      className="pl-9 min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <Label htmlFor="password">Password</Label>
                    {!isSignUp && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowForgotPassword(true)
                          setError(null)
                          setSuccess(null)
                          setEmail('')
                          setPassword('')
                        }}
                        className="text-xs text-primary-600 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 dark:text-neutral-500 pointer-events-none" />
                    <Input
                      id="password"
                      type={isSignUp ? (showSignUpPassword ? 'text' : 'password') : (showPassword ? 'text' : 'password')}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder={isSignUp ? 'At least 6 characters' : 'Enter your password'}
                      className="pl-9 pr-10 min-h-[44px]"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => isSignUp ? setShowSignUpPassword(s => !s) : setShowPassword(s => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors cursor-pointer"
                      aria-label={(isSignUp ? showSignUpPassword : showPassword) ? 'Hide password' : 'Show password'}
                    >
                      {(isSignUp ? showSignUpPassword : showPassword)
                        ? <EyeOff className="w-4 h-4" />
                        : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isSignUp && (
                  <div className="space-y-1.5">
                    <Label htmlFor="confirmPassword">Confirm Password</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 dark:text-neutral-500 pointer-events-none" />
                      <Input
                        id="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        placeholder="Re-enter your password"
                        className="pl-9 pr-10 min-h-[44px]"
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setShowConfirmPassword(s => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors cursor-pointer"
                        aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {/* Error Alert */}
                {error && (
                  <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 text-sm" role="alert">
                    {error}
                  </div>
                )}

                {/* Success Alert */}
                {success && (
                  <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-sm" role="alert">
                    {success}
                  </div>
                )}

                {/* Resend verification email section */}
                {showResendVerification && (
                  <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 rounded-xl p-4 space-y-3">
                    <p className="text-sm text-blue-800 dark:text-blue-200">
                      Didn't receive the verification email? Check your spam folder or resend it.
                    </p>
                    <Button
                      type="button"
                      onClick={handleResendVerification}
                      loading={resending}
                      variant="primary"
                      size="md"
                      className="w-full min-h-[44px]"
                    >
                      Resend Verification Email
                    </Button>
                  </div>
                )}

                <Button
                  type="submit"
                  loading={loading}
                  variant="primary"
                  size="md"
                  className="w-full min-h-[44px]"
                >
                  {isSignUp ? 'Create Account' : 'Sign In'}
                </Button>
              </form>

              {/* Divider */}
              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-neutral-200/80 dark:border-[#1a2e23]" />
                </div>
                <div className="relative flex justify-center">
                  <span className="bg-white dark:bg-[#0f1a14] px-3 text-xs text-neutral-400">or</span>
                </div>
              </div>

              {/* Google Sign-In Button */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
                className="w-full flex items-center justify-center gap-3 min-h-[44px] px-4 py-2.5 bg-white dark:bg-[#14221b] border border-neutral-200/90 dark:border-[#1a2e23] rounded-xl text-sm font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-[#182b20] transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-xs cursor-pointer"
              >
                {googleLoading ? (
                  <div className="w-5 h-5 border-2 border-neutral-300 dark:border-neutral-700 border-t-primary-500 rounded-full animate-spin" />
                ) : (
                  <svg className="w-5 h-5" viewBox="0 0 24 24">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                  </svg>
                )}
                <span>{googleLoading ? 'Connecting...' : 'Continue with Google'}</span>
              </button>

              <div className="mt-6 pt-5 border-t border-neutral-100 dark:border-[#1a2e23] text-center">
                <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-3">
                  {isSignUp ? 'Already have an account?' : "Don't have an account?"}
                </p>
                <Button
                  onClick={switchMode}
                  variant="outline"
                  size="md"
                  className="w-full min-h-[44px]"
                >
                  {isSignUp ? 'Sign In' : 'Create Account'}
                </Button>

                {/* Resend verification link on sign-in side */}
                {!isSignUp && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowResendVerification(true)
                      setResendEmail(email)
                    }}
                    className="mt-3 text-sm text-primary-600 dark:text-emerald-400 hover:underline min-h-[44px] inline-flex items-center cursor-pointer font-medium"
                  >
                    Didn't get verification email?
                  </button>
                )}

                {/* Resend verification panel (shown on sign-in side) */}
                {!isSignUp && showResendVerification && !success && (
                  <div className="mt-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 rounded-xl p-4 space-y-3 text-left">
                    <Label className="text-sm text-blue-800 dark:text-blue-200">Enter your email to resend verification</Label>
                    <Input
                      type="email"
                      value={resendEmail}
                      onChange={(e) => setResendEmail(e.target.value)}
                      placeholder="your@email.com"
                      className="min-h-[44px]"
                    />
                    <Button
                      type="button"
                      onClick={handleResendVerification}
                      loading={resending}
                      variant="primary"
                      size="md"
                      className="w-full min-h-[44px]"
                    >
                      Resend Verification Email
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </motion.div>
      </div>
    </div>
  )
}
