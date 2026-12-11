// src/components/AuthGateway.jsx
import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Lock,
  Mail,
  User,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Sparkles,
  KeyRound,
} from 'lucide-react';
import {
  signIn,
  isDemoSignInAvailable,
  requestAccess,
  completeFirstLoginPasswordChange,
  requestEmailOtp,
  verifyEmailOtp,
  requestPasswordReset,
} from '../services/authService';
import PasswordInput from './PasswordInput';

export default function AuthGateway({
  onAuthSuccess,
  sessionExpiredMessage = '',
  onClearSessionMessage,
  enableDemoAutofill = typeof import.meta !== 'undefined' &&
    (import.meta.env?.VITE_ENABLE_DEMO_LOGIN === 'true' || import.meta.env?.VITE_ENABLE_DEMO_AUTOFILL === 'true' || Boolean(import.meta.env?.DEV)),
}) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup' | 'otp' | 'reset_request'
  const [demoAvailable, setDemoAvailable] = useState(false);
  useEffect(() => {
    if (!enableDemoAutofill) return;
    let active = true;
    isDemoSignInAvailable().then((available) => { if (active) setDemoAvailable(available); });
    return () => { active = false; };
  }, [enableDemoAutofill]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentTo, setOtpSentTo] = useState('');
  const [otpChallengeToken, setOtpChallengeToken] = useState('');
  const [otpDeliveryFailed, setOtpDeliveryFailed] = useState(false);
  const [resetSubmittedMsg, setResetSubmittedMsg] = useState('');
  const [error, setError] = useState('');
  const [accountGate, setAccountGate] = useState(null); // null | 'pending' | 'suspended' | 'must_change_password' | 'signup_submitted'
  const [gateDetails, setGateDetails] = useState('');

  // First-login forced password reset state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pendingTempUserEmail, setPendingTempUserEmail] = useState('');
  const [pendingTempPass, setPendingTempPass] = useState('');
  const loginInFlight = useRef(false);
  const [signingIn, setSigningIn] = useState(false);

  async function runLogin(login) {
    if (loginInFlight.current) return null;
    loginInFlight.current = true;
    setSigningIn(true);
    try { return await login(); }
    catch { return { ok: false, error: 'Could not start your session. Try again.' }; }
    finally { loginInFlight.current = false; setSigningIn(false); }
  }

  const handleSignInSubmit = async (e) => {
    e.preventDefault();
    onClearSessionMessage?.();
    setError('');
    setAccountGate(null);
    setGateDetails('');

    const res = await runLogin(() => signIn(email, password));
    if (!res) return;
    if (res.gate === 'pending') {
      setAccountGate('pending');
      setGateDetails(res.user?.email || email);
      return;
    }
    if (res.gate === 'suspended') {
      setAccountGate('suspended');
      setGateDetails(res.error || 'Account Suspended — Contact Administrator.');
      return;
    }
    if (res.gate === 'must_change_password') {
      setPendingTempUserEmail(res.user?.email || email);
      setPendingTempPass(password);
      setAccountGate('must_change_password');
      return;
    }
    if (!res.ok) {
      setError(res.error || 'Authentication failed.');
      return;
    }

    onAuthSuccess?.(res.user, res.token);
  };

  const handleRequestAccessSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const res = await requestAccess({
      name: fullName,
      email,
      password,
      role: 'student',
    });
    if (!res.ok) {
      setError(res.error || 'Could not submit access request.');
      return;
    }
    setAccountGate('signup_submitted');
    setGateDetails('student');
  };

  const handlePasswordChangeSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    const res = await runLogin(() => completeFirstLoginPasswordChange(
      pendingTempUserEmail,
      pendingTempPass,
      newPassword
    ));
    if (!res) return;
    if (!res.ok) {
      setError(res.error || 'Could not update password.');
      return;
    }
    onAuthSuccess?.(res.user, res.token);
  };

  const handleRequestOtpSubmit = async (e) => {
    e?.preventDefault?.();
    setError('');
    setOtpDeliveryFailed(false);
    setAccountGate(null);
    const res = await requestEmailOtp(email);
    if (res.gate === 'pending') {
      setAccountGate('pending');
      setGateDetails(email);
      return;
    }
    if (res.gate === 'suspended') {
      setAccountGate('suspended');
      setGateDetails(res.error);
      return;
    }
    if (!res.ok) {
      const errMsg = res.error || 'Could not send OTP.';
      const isAccountNotFound = /no account found/i.test(errMsg);
      setOtpDeliveryFailed(!isAccountNotFound);
      setError(isAccountNotFound ? errMsg : `Email delivery failed: ${errMsg}`);
      return;
    }
    setOtpSentTo(res.email);
    setOtpChallengeToken(res.challengeToken || '');
  };

  const handleVerifyOtpSubmit = async (e) => {
    e.preventDefault();
    onClearSessionMessage?.();
    setError('');
    const res = await runLogin(() => verifyEmailOtp(otpSentTo || email, otpCode, otpChallengeToken));
    if (!res) return;
    if (res.gate === 'must_change_password') {
      setPendingTempUserEmail(res.user?.email || email);
      setPendingTempPass('');
      setAccountGate('must_change_password');
      return;
    }
    if (!res.ok) {
      setError(res.error || 'OTP verification failed.');
      return;
    }
    onAuthSuccess?.(res.user, res.token);
  };

  const handleResetRequestSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setResetSubmittedMsg('');
    const res = await requestPasswordReset(email);
    if (!res.ok) {
      setError(res.error || 'Unable to submit password reset request.');
      return;
    }
    setResetSubmittedMsg(
      res.message || `Password reset request submitted for ${email}. An Admin will approve and email your temporary password.`
    );
  };

  const applyDemoCredentials = (role) => {
    if (loginInFlight.current) return;
    onClearSessionMessage?.();
    setMode('signin');
    setAccountGate(null);
    setError('');
    if (role === 'student') {
      setEmail('alex.liu@cognira.ai');
      setPassword('Student@2026!');
    } else if (role === 'teacher') {
      setEmail('aris.thorne@cognira.ai');
      setPassword('Teacher@2026!');
    } else {
      setEmail('admin@cognira.ai');
      setPassword('Admin@2026!');
    }
  };

  return (
    <div onInputCapture={onClearSessionMessage} className="min-h-screen bg-[#090d16] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden border border-slate-800 bg-slate-900/70 shadow-2xl">
        {/* Left Brand Showcase Panel */}
        <div className="hidden lg:flex lg:col-span-6 flex-col justify-between p-8 bg-gradient-to-br from-indigo-950/70 via-[#0d1220] to-slate-950 border-r border-slate-800/80">
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/25">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <span className="font-extrabold text-xl tracking-tight text-slate-100">
                  cognira<span className="text-indigo-400">AI</span>
                </span>
                <p className="text-[11px] text-slate-400 font-medium">
                  Role-Isolated Learning Intelligence
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-100 leading-snug">
                Master concepts faster with AI-verified active recall.
              </h1>
              <p className="text-xs text-slate-400 leading-relaxed">
                Separate passive video/PDF completion from verified &gt;60% quiz mastery, spaced-repetition flashcards, and strict RBAC workspace security.
              </p>
            </div>
          </div>

          {/* Interactive Preview Widget */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Adaptive Mastery Preview</span>
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                &gt;60% Verified
              </span>
            </div>
            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between text-[11px] font-semibold mb-1">
                  <span className="text-slate-400">Passive Progress (Video / PDF)</span>
                  <span className="text-indigo-400">84%</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full w-[84%] bg-indigo-500 rounded-full" />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[11px] font-semibold mb-1">
                  <span className="text-slate-400">Active Mastery (6-Q Assessment)</span>
                  <span className="text-emerald-400">78%</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full w-[78%] bg-emerald-400 rounded-full" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Auth Panel */}
        <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-center space-y-6 bg-[#0d111d]">
          {/* Mobile Brand Header */}
          <div className="flex lg:hidden items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500 flex items-center justify-center text-white">
              <Bot className="w-4 h-4" />
            </div>
            <span className="font-extrabold text-lg text-slate-100">
              cognira<span className="text-indigo-400">AI</span>
            </span>
          </div>

          {/* Mode Tab Toggle */}
          {accountGate !== 'must_change_password' && (
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-950 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setAccountGate(null);
                }}
                className={`py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                  mode === 'signin'
                    ? 'bg-indigo-500 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                  setAccountGate(null);
                }}
                className={`py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-indigo-500 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Request Access
              </button>
            </div>
          )}

          {/* Account Status Gates */}
          {accountGate === 'pending' && (
            <div
              role="status"
              className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-1.5"
            >
              <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
                <Clock className="w-4 h-4 shrink-0" />
                <span>Access Pending Admin Approval</span>
              </div>
              <p className="text-xs text-slate-300">
                Your account ({gateDetails}) is awaiting administrator review. Workspace access will unlock once approved.
              </p>
            </div>
          )}

          {accountGate === 'suspended' && (
            <div
              role="alert"
              className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-1.5"
            >
              <div className="flex items-center gap-2 text-rose-400 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Account Suspended — Contact Administrator</span>
              </div>
              <p className="text-xs text-slate-300">{gateDetails}</p>
            </div>
          )}

          {accountGate === 'signup_submitted' && (
            <div
              role="status"
              className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5"
            >
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Access Request Submitted</span>
              </div>
              <p className="text-xs text-slate-300">
                Your <span className="font-bold capitalize">{gateDetails}</span> request is now pending Admin approval before sign-in is enabled.
              </p>
            </div>
          )}

          {sessionExpiredMessage && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 font-semibold flex items-center gap-2"
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>{sessionExpiredMessage}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 font-semibold"
            >
              {error}
            </div>
          )}

          {/* Forced Password Change Gate */}
          {accountGate === 'must_change_password' ? (
            <form onSubmit={handlePasswordChangeSubmit} className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-indigo-400 font-bold text-sm">
                  <KeyRound className="w-4 h-4" />
                  <span>Create Permanent Password</span>
                </div>
                <p className="text-xs text-slate-400">
                  Your account was provisioned with a temporary password. Set a permanent password (8+ characters) to unlock your workspace.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    New Permanent Password
                  </label>
                  <PasswordInput
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    resetTrigger={accountGate}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Confirm Permanent Password
                  </label>
                  <PasswordInput
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter permanent password"
                    resetTrigger={accountGate}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                Save Password &amp; Enter Workspace
              </button>
            </form>
          ) : mode === 'signin' ? (
            <form onSubmit={handleSignInSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@cognira.ai"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Password</label>
                <PasswordInput
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  leftIcon={<Lock className="w-4 h-4" />}
                  resetTrigger={mode}
                />
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                <span>Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('otp');
                    setError('');
                    setOtpSentTo('');
                    setOtpCode('');
                  }}
                  className="text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer"
                >
                  Login via Email OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('reset_request');
                    setError('');
                    setResetSubmittedMsg('');
                  }}
                  className="text-slate-400 hover:text-slate-200 font-semibold cursor-pointer"
                >
                  Request Admin Password Reset
                </button>
              </div>

              {enableDemoAutofill && demoAvailable && (
                <div className="pt-3 border-t border-slate-800/80 space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Demo Quick-Fill (Isolated Accounts)
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => applyDemoCredentials('student')}
                      disabled={signingIn}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] font-semibold text-slate-200 cursor-pointer"
                    >
                      Student
                    </button>
                    <button
                      type="button"
                      onClick={() => applyDemoCredentials('teacher')}
                      disabled={signingIn}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] font-semibold text-slate-200 cursor-pointer"
                    >
                      Teacher
                    </button>
                    <button
                      type="button"
                      onClick={() => applyDemoCredentials('admin')}
                      disabled={signingIn}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] font-semibold text-slate-200 cursor-pointer"
                    >
                      Admin
                    </button>
                  </div>
                </div>
              )}
            </form>
          ) : mode === 'otp' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-indigo-400">Login via Email OTP</h3>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                  }}
                  className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Back to Password Sign In
                </button>
              </div>
              {!otpSentTo ? (
                <form onSubmit={handleRequestOtpSubmit} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Registered Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@cognira.ai"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-bold text-xs sm:text-sm cursor-pointer"
                  >
                    Send 6-Digit OTP
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtpSubmit} className="space-y-3">
                  <p className="text-xs text-slate-300">
                    6-digit OTP dispatched to <span className="font-bold text-indigo-300">{otpSentTo}</span> (valid 10 min).
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">6-Digit OTP Code</label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm font-mono tracking-widest text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-bold text-xs sm:text-sm cursor-pointer"
                  >
                    Verify OTP &amp; Sign In
                  </button>
                </form>
              )}
              {otpDeliveryFailed && error && (
                <button
                  type="button"
                  onClick={handleRequestOtpSubmit}
                  className="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold cursor-pointer"
                >
                  Retry Sending OTP Email
                </button>
              )}
            </div>
          ) : mode === 'reset_request' ? (
            <form onSubmit={handleResetRequestSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-indigo-400">Request Admin Password Reset</h3>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                  }}
                  className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Back
                </button>
              </div>
              {resetSubmittedMsg && (
                <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 font-semibold">
                  {resetSubmittedMsg}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Account Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@cognira.ai"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-bold text-xs sm:text-sm cursor-pointer"
              >
                Submit Reset Request to Admin
              </button>
            </form>
          ) : (
            <form onSubmit={handleRequestAccessSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Jordan Rivera"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="jordan@university.edu"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Password</label>
                <PasswordInput
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  leftIcon={<Lock className="w-4 h-4" />}
                  resetTrigger={mode}
                />
              </div>

              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
                Self-registered accounts are created as <span className="text-indigo-400 font-semibold">Student</span> (pending Admin approval). Teacher and Admin accounts are provisioned exclusively by an Administrator.
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                Submit Access Request
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
