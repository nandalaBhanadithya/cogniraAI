// src/components/PasswordInput.jsx
import React, { useState, useEffect, useRef } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export default function PasswordInput({
  value,
  onChange,
  placeholder = 'Enter password',
  required = false,
  id,
  name,
  autoComplete,
  leftIcon = null,
  className = '',
  resetTrigger = null,
  ...rest
}) {
  const [showPassword, setShowPassword] = useState(false);
  const inputRef = useRef(null);

  // Reset visibility when route/mode/resetTrigger changes
  useEffect(() => {
    setShowPassword(false);
  }, [resetTrigger]);

  // Reset visibility automatically on parent form submission
  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return undefined;
    const handleResetOnSubmit = () => setShowPassword(false);
    form.addEventListener('submit', handleResetOnSubmit);
    return () => form.removeEventListener('submit', handleResetOnSubmit);
  }, []);

  const paddingLeftClass = leftIcon ? 'pl-9' : 'px-3.5';

  return (
    <div className="relative">
      {leftIcon && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 flex items-center">
          {leftIcon}
        </span>
      )}
      <input
        ref={inputRef}
        id={id}
        name={name}
        type={showPassword ? 'text' : 'password'}
        required={required}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className={`w-full ${paddingLeftClass} pr-10 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 transition-colors ${className}`}
        {...rest}
      />
      <button
        type="button"
        onClick={() => setShowPassword((prev) => !prev)}
        aria-label={showPassword ? 'Hide password' : 'Show password'}
        aria-pressed={showPassword}
        className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
      >
        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}
