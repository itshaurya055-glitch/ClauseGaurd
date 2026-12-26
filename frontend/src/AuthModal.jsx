import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, X, ArrowRight } from 'lucide-react';

export default function AuthModal({ isOpen, initialTab, onClose, onAuthenticate }) {
  const [tab, setTab] = useState(initialTab); // 'login' | 'signup' | 'confirm' | 'forgot' | 'reset'
  const [banner, setBanner] = useState(null); // { text, type: 'info' | 'error' }
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [showSignupPw, setShowSignupPw] = useState(false);
  const [showResetPw, setShowResetPw] = useState(false);
  const [loading, setLoading] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginErrors, setLoginErrors] = useState({});

  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupErrors, setSignupErrors] = useState({});

  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyErrors, setVerifyErrors] = useState({});

  const [forgotEmail, setForgotEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetErrors, setResetErrors] = useState({});

  useEffect(() => {
    setTab(initialTab);
    setBanner(null);
    setLoginErrors({});
    setSignupErrors({});
    setVerifyErrors({});
    setResetErrors({});
  }, [initialTab, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  const isValidEmail = (email) => /^[^@\s]{1,64}@[^@\s.]+\.[^@\s]{1,253}$/.test(email);

  const validatePassword = (pw) => {
    if (!pw || pw.length < 8) return 'Password must be at least 8 characters.';
    if (pw.length > 128) return 'Password must be 128 characters or fewer.';
    if (!/[a-z]/.test(pw)) return 'Include at least one lowercase letter.';
    if (!/[A-Z]/.test(pw)) return 'Include at least one uppercase letter.';
    if (!/\d/.test(pw)) return 'Include at least one number.';
    return '';
  };

  const getStrength = (pw) => {
    if (!pw) return { width: '0%', color: 'bg-[#9B3A32]', label: '', text: '' };
    let score = 0;
    if (pw.length >= 8) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (pw.length >= 12 || /[^A-Za-z0-9]/.test(pw)) score++;
    if (score <= 1) return { width: '28%', color: 'bg-[#9B3A32]', label: 'Weak', text: 'text-[#9B3A32]' };
    if (score === 2) return { width: '58%', color: 'bg-[#B47A12]', label: 'Fair', text: 'text-[#9A6300]' };
    if (score === 3) return { width: '82%', color: 'bg-[#1D5E3A]', label: 'Good', text: 'text-[#1D5E3A]' };
    return { width: '100%', color: 'bg-[#133C2D]', label: 'Strong', text: 'text-[#133C2D]' };
  };

  const postAuth = async (url, payload) => {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setBanner(null);
    const email = loginEmail.trim().toLowerCase();
    const errs = {};
    if (!email || !isValidEmail(email)) errs.email = 'Please enter a valid email address.';
    if (!loginPassword) errs.password = 'Please enter your password.';
    setLoginErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      const { ok, data } = await postAuth('/auth/login', { email, password: loginPassword });
      if (!ok) {
        if (data?.needsConfirmation) {
          setVerifyEmail(data.email || email);
          setVerifyCode('');
          setTab('confirm');
          setBanner({ type: 'info', text: data.error || 'Please verify your email address first.' });
          return;
        }
        setBanner({ type: 'error', text: data?.error || 'Could not log in. Please try again.' });
        return;
      }
      setLoginPassword('');
      onAuthenticate(data.user.name || data.user.email, data.user.email, 'login');
    } catch {
      setBanner({ type: 'error', text: 'Network error. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSignupSubmit = async (e) => {
    e.preventDefault();
    setBanner(null);
    const name = signupName.trim();
    const email = signupEmail.trim().toLowerCase();
    const errs = {};
    if (name.length < 2) errs.name = 'Please enter your full name.';
    if (!email || !isValidEmail(email)) errs.email = 'Please enter a valid email address.';
    const pwErr = validatePassword(signupPassword);
    if (pwErr) errs.password = pwErr;
    setSignupErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      const { ok, data } = await postAuth('/auth/signup', { name, email, password: signupPassword });
      if (!ok) {
        setBanner({ type: 'error', text: data?.error || 'Could not create account.' });
        return;
      }
      setSignupPassword('');
      setVerifyEmail(data.email || email);
      setLoginEmail(data.email || email);
      setVerifyCode('');
      setTab('confirm');
      setBanner({
        type: 'info',
        text: 'Account created! Enter the 6-digit verification code sent to your email.',
      });
    } catch {
      setBanner({ type: 'error', text: 'Network error. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmSubmit = async (e) => {
    e.preventDefault();
    setBanner(null);
    const email = verifyEmail.trim().toLowerCase();
    const code = verifyCode.trim();
    const errs = {};
    if (!email || !isValidEmail(email)) errs.email = 'Please enter a valid email address.';
    if (!/^\d{6}$/.test(code)) errs.code = 'Enter the 6-digit verification code.';
    setVerifyErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      const { ok, data } = await postAuth('/auth/confirm', { email, code });
      if (!ok) {
        setBanner({ type: 'error', text: data?.error || 'Invalid or expired code.' });
        return;
      }
      setLoginEmail(email);
      setVerifyCode('');
      setTab('login');
      setBanner({ type: 'info', text: 'Email verified! You can now log in.' });
    } catch {
      setBanner({ type: 'error', text: 'Network error. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    setBanner(null);
    const email = verifyEmail.trim().toLowerCase();
    if (!email || !isValidEmail(email)) {
      setVerifyErrors({ email: 'Please enter a valid email address.' });
      return;
    }
    setLoading(true);
    try {
      const { data } = await postAuth('/auth/resend', { email });
      setBanner({
        type: 'info',
        text: data?.message || data?.error || 'Verification code requested.',
      });
    } catch {
      setBanner({ type: 'error', text: 'Could not resend code right now.' });
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setBanner(null);
    const email = forgotEmail.trim().toLowerCase();
    if (!email || !isValidEmail(email)) {
      setResetErrors({ email: 'Please enter a valid email address.' });
      return;
    }
    setResetErrors({});
    setLoading(true);
    try {
      const { ok, data } = await postAuth('/auth/forgot', { email });
      if (!ok) {
        setBanner({ type: 'error', text: data?.error || 'Could not request reset code.' });
        return;
      }
      setForgotEmail(email);
      setResetCode('');
      setResetPassword('');
      setTab('reset');
      setBanner({
        type: 'info',
        text: data?.message || 'If an account exists for this email, a reset code has been sent.',
      });
    } catch {
      setBanner({ type: 'error', text: 'Network error. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setBanner(null);
    const email = forgotEmail.trim().toLowerCase();
    const code = resetCode.trim();
    const errs = {};
    if (!email || !isValidEmail(email)) errs.email = 'Please enter a valid email address.';
    if (!/^\d{6}$/.test(code)) errs.code = 'Enter the 6-digit reset code.';
    const pwErr = validatePassword(resetPassword);
    if (pwErr) errs.password = pwErr;
    setResetErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setLoading(true);
    try {
      const { ok, data } = await postAuth('/auth/reset', {
        email,
        code,
        newPassword: resetPassword,
      });
      if (!ok) {
        setBanner({ type: 'error', text: data?.error || 'Could not reset password.' });
        return;
      }
      setLoginEmail(email);
      setResetPassword('');
      setResetCode('');
      setTab('login');
      setBanner({ type: 'info', text: 'Password updated! Please log in with your new password.' });
    } catch {
      setBanner({ type: 'error', text: 'Network error. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const signupStrength = getStrength(signupPassword);
  const resetStrength = getStrength(resetPassword);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#0F2A20]/35 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
    >
      <div className="relative w-full max-w-[440px] bg-[#F9F8F4] border border-[#D8DDD6] rounded-[14px] shadow-[0_24px_50px_-16px_rgba(15,42,32,0.28)] overflow-hidden">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close authentication modal"
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[#6E7678] hover:text-[#122634] hover:bg-[#EDF3EF] transition-colors focus:outline-none"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-6 sm:p-7">
          {(tab === 'login' || tab === 'signup') && (
            <div className="grid grid-cols-2 p-1 bg-[#EDF3EF] rounded-[8px] border border-[#D8DDD6] mb-6 mr-8">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setBanner(null);
                }}
                className={`py-2 text-[13px] font-medium rounded-[6px] transition-all focus:outline-none ${
                  tab === 'login' ? 'bg-[#133C2D] text-white shadow-sm' : 'text-[#4E585B] hover:text-[#122634]'
                }`}
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('signup');
                  setBanner(null);
                }}
                className={`py-2 text-[13px] font-medium rounded-[6px] transition-all focus:outline-none ${
                  tab === 'signup' ? 'bg-[#133C2D] text-white shadow-sm' : 'text-[#4E585B] hover:text-[#122634]'
                }`}
              >
                Create account
              </button>
            </div>
          )}

          {banner && (
            <div
              role={banner.type === 'error' ? 'alert' : 'status'}
              className={`mb-4 rounded-[8px] px-3.5 py-2.5 text-[12.5px] font-medium border ${
                banner.type === 'error'
                  ? 'bg-[#FDF2F1] border-[#F2C9C5] text-[#9B3A32]'
                  : 'bg-[#EDF3EF] border-[#CFE0D4] text-[#133C2D]'
              }`}
            >
              {banner.text}
            </div>
          )}

          {tab === 'login' && (
            <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
              <div>
                <h2
                  id="auth-modal-heading"
                  className="font-serif text-[32px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal"
                >
                  Welcome <span className="italic text-[#133C2D]">back.</span>
                </h2>
                <p className="text-[13.5px] text-[#4E585B] mt-1.5">
                  Sign in securely to your OpenClause account.
                </p>
              </div>

              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                    Email address
                  </label>
                  <input
                    type="email"
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-[7px] border border-[#D8DDD6] bg-white px-3.5 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                  />
                  {loginErrors.email && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">{loginErrors.email}</p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[12.5px] font-medium text-[#122634]">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(loginEmail);
                        setResetErrors({});
                        setBanner(null);
                        setTab('forgot');
                      }}
                      className="text-[12px] font-medium text-[#133C2D] hover:underline focus:outline-none"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showLoginPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-[7px] border border-[#D8DDD6] bg-white pl-3.5 pr-10 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPw((s) => !s)}
                      aria-label="Show or hide password"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E7678] hover:text-[#122634] p-1 focus:outline-none"
                    >
                      {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {loginErrors.password && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">
                      {loginErrors.password}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="group w-full inline-flex items-center justify-center gap-2 bg-[#133C2D] hover:bg-[#0D2B20] text-white text-[14px] font-medium py-2.5 px-5 rounded-[7px] shadow-sm transition-all disabled:opacity-75"
              >
                <span>{loading ? 'Signing in…' : 'Log in'}</span>
                {!loading && <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />}
              </button>

              <p className="text-center text-[12.5px] text-[#4E585B] pt-1">
                New to OpenClause?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setTab('signup');
                    setBanner(null);
                  }}
                  className="font-medium text-[#133C2D] hover:underline focus:outline-none"
                >
                  Create an account
                </button>
              </p>
            </form>
          )}

          {tab === 'signup' && (
            <form onSubmit={handleSignupSubmit} noValidate className="space-y-4">
              <div>
                <h2
                  id="auth-modal-heading"
                  className="font-serif text-[32px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal"
                >
                  Create your <span className="italic text-[#133C2D]">account.</span>
                </h2>
                <p className="text-[13.5px] text-[#4E585B] mt-1.5">
                  We'll send a 6-digit code to verify your email.
                </p>
              </div>

              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                    Full name
                  </label>
                  <input
                    type="text"
                    autoComplete="name"
                    value={signupName}
                    onChange={(e) => setSignupName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full rounded-[7px] border border-[#D8DDD6] bg-white px-3.5 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                  />
                  {signupErrors.name && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">{signupErrors.name}</p>
                  )}
                </div>

                <div>
                  <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                    Email address
                  </label>
                  <input
                    type="email"
                    autoComplete="email"
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-[7px] border border-[#D8DDD6] bg-white px-3.5 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                  />
                  {signupErrors.email && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">{signupErrors.email}</p>
                  )}
                </div>

                <div>
                  <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showSignupPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="8+ chars, upper, lower & number"
                      className="w-full rounded-[7px] border border-[#D8DDD6] bg-white pl-3.5 pr-10 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignupPw((s) => !s)}
                      aria-label="Show or hide password"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E7678] hover:text-[#122634] p-1 focus:outline-none"
                    >
                      {showSignupPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex-1 h-1.5 bg-[#E5E4DE] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${signupStrength.color}`}
                        style={{ width: signupStrength.width }}
                      />
                    </div>
                    <span className={`text-[11px] font-medium min-w-[48px] text-right ${signupStrength.text}`}>
                      {signupStrength.label}
                    </span>
                  </div>
                  {signupErrors.password && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">
                      {signupErrors.password}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="group w-full inline-flex items-center justify-center gap-2 bg-[#133C2D] hover:bg-[#0D2B20] text-white text-[14px] font-medium py-2.5 px-5 rounded-[7px] shadow-sm transition-all disabled:opacity-75"
              >
                <span>{loading ? 'Creating account…' : 'Create account'}</span>
                {!loading && <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />}
              </button>

              <p className="text-center text-[12.5px] text-[#4E585B] pt-1">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setBanner(null);
                  }}
                  className="font-medium text-[#133C2D] hover:underline focus:outline-none"
                >
                  Log in
                </button>
              </p>
            </form>
          )}

          {tab === 'confirm' && (
            <form onSubmit={handleConfirmSubmit} noValidate className="space-y-4">
              <div>
                <h2
                  id="auth-modal-heading"
                  className="font-serif text-[30px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal"
                >
                  Verify your <span className="italic text-[#133C2D]">email.</span>
                </h2>
                <p className="text-[13.5px] text-[#4E585B] mt-1.5">
                  Enter the 6-digit code sent to your inbox.
                </p>
              </div>

              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                    Email address
                  </label>
                  <input
                    type="email"
                    value={verifyEmail}
                    onChange={(e) => setVerifyEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-[7px] border border-[#D8DDD6] bg-white px-3.5 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                  />
                  {verifyErrors.email && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">{verifyErrors.email}</p>
                  )}
                </div>

                <div>
                  <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                    6-digit verification code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full rounded-[7px] border border-[#D8DDD6] bg-white px-3.5 py-2.5 font-mono tracking-[0.2em] text-[15px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                  />
                  {verifyErrors.code && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">{verifyErrors.code}</p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#133C2D] hover:bg-[#0D2B20] text-white text-[14px] font-medium py-2.5 px-5 rounded-[7px] shadow-sm transition-all disabled:opacity-75"
              >
                {loading ? 'Verifying…' : 'Verify email'}
              </button>

              <div className="flex items-center justify-between text-[12.5px] pt-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResendCode}
                  className="font-medium text-[#133C2D] hover:underline focus:outline-none"
                >
                  Resend code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setBanner(null);
                  }}
                  className="text-[#4E585B] hover:text-[#122634] focus:outline-none"
                >
                  Back to log in
                </button>
              </div>
            </form>
          )}

          {tab === 'forgot' && (
            <form onSubmit={handleForgotSubmit} noValidate className="space-y-4">
              <div>
                <h2
                  id="auth-modal-heading"
                  className="font-serif text-[30px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal"
                >
                  Reset your <span className="italic text-[#133C2D]">password.</span>
                </h2>
                <p className="text-[13.5px] text-[#4E585B] mt-1.5">
                  We'll send a 6-digit reset code if an account exists for your email.
                </p>
              </div>

              <div>
                <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                  Email address
                </label>
                <input
                  type="email"
                  autoComplete="email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-[7px] border border-[#D8DDD6] bg-white px-3.5 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                />
                {resetErrors.email && (
                  <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">{resetErrors.email}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#133C2D] hover:bg-[#0D2B20] text-white text-[14px] font-medium py-2.5 px-5 rounded-[7px] shadow-sm transition-all disabled:opacity-75"
              >
                {loading ? 'Sending code…' : 'Send reset code'}
              </button>

              <p className="text-center text-[12.5px] pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setBanner(null);
                  }}
                  className="text-[#4E585B] hover:text-[#122634] focus:outline-none"
                >
                  Back to log in
                </button>
              </p>
            </form>
          )}

          {tab === 'reset' && (
            <form onSubmit={handleResetSubmit} noValidate className="space-y-4">
              <div>
                <h2
                  id="auth-modal-heading"
                  className="font-serif text-[30px] leading-[1.1] tracking-[-0.02em] text-[#122634] font-normal"
                >
                  Choose a new <span className="italic text-[#133C2D]">password.</span>
                </h2>
                <p className="text-[13.5px] text-[#4E585B] mt-1.5">
                  Enter the 6-digit code from your email and your new password.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                    6-digit reset code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full rounded-[7px] border border-[#D8DDD6] bg-white px-3.5 py-2.5 font-mono tracking-[0.2em] text-[15px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                  />
                  {resetErrors.code && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">{resetErrors.code}</p>
                  )}
                </div>

                <div>
                  <label className="block text-[12.5px] font-medium text-[#122634] mb-1">
                    New password
                  </label>
                  <div className="relative">
                    <input
                      type={showResetPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder="8+ chars, upper, lower & number"
                      className="w-full rounded-[7px] border border-[#D8DDD6] bg-white pl-3.5 pr-10 py-2.5 text-[13.5px] text-[#122634] focus:outline-none focus:ring-2 focus:ring-[#133C2D]/20 focus:border-[#133C2D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPw((s) => !s)}
                      aria-label="Show or hide password"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E7678] hover:text-[#122634] p-1 focus:outline-none"
                    >
                      {showResetPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex-1 h-1.5 bg-[#E5E4DE] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${resetStrength.color}`}
                        style={{ width: resetStrength.width }}
                      />
                    </div>
                    <span className={`text-[11px] font-medium min-w-[48px] text-right ${resetStrength.text}`}>
                      {resetStrength.label}
                    </span>
                  </div>
                  {resetErrors.password && (
                    <p className="mt-1 text-[12px] text-[#9B3A32] font-medium">{resetErrors.password}</p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#133C2D] hover:bg-[#0D2B20] text-white text-[14px] font-medium py-2.5 px-5 rounded-[7px] shadow-sm transition-all disabled:opacity-75"
              >
                {loading ? 'Updating…' : 'Update password'}
              </button>

              <p className="text-center text-[12.5px] pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setBanner(null);
                  }}
                  className="text-[#4E585B] hover:text-[#122634] focus:outline-none"
                >
                  Back to log in
                </button>
              </p>
            </form>
          )}
        </div>

        <div className="bg-[#EDF3EF]/70 border-t border-[#D8DDD6] px-6 py-3 text-center">
          <p className="text-[11.5px] text-[#6E7678]">
            Your session is kept private and encrypted.
          </p>
        </div>
      </div>
    </div>
  );
}
