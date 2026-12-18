import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { extractApiErrorMessage } from '../services/apiClient.js';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const redirectTo = location.state?.from || '/';

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const user = await login(values);
      toast.success('Welcome back', `Signed in as ${user.name}`);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'Invalid email or password'));
    }
  };

  const fillDemo = (email) => {
    setValue('email', email);
    setValue('password', 'Password123!');
  };

  return (
    <div className="max-w-md mx-auto py-8">
      <div className="bg-[#FFFDF9] border border-stone-200 rounded-2xl p-8 shadow-xs">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C84B31] font-semibold">
          Box Office Access
        </p>
        <h1 className="font-display text-4xl text-[#141311] mt-1">Sign in</h1>
        <p className="text-sm text-stone-600 mt-1.5">
          Reserve seats, complete payments, and manage your bookings.
        </p>

        {serverError && (
          <div
            role="alert"
            className="mt-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="login-email" className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-1.5">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              {...register('email')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40 focus:border-[#C84B31]"
              placeholder="you@example.com"
            />
            {errors.email && (
              <p className="mt-1 text-xs text-rose-700">{errors.email.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-1.5">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              {...register('password')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40 focus:border-[#C84B31]"
              placeholder="••••••••"
            />
            {errors.password && (
              <p className="mt-1 text-xs text-rose-700">{errors.password.message}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 rounded-xl bg-[#141311] text-[#FFFDF9] text-sm font-semibold hover:bg-[#C84B31] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-stone-200">
          <p className="text-[11px] font-mono uppercase tracking-wider text-stone-500 mb-2">
            Seeded demo accounts
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fillDemo('customer@ticketing.local')}
              className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-mono text-stone-700 cursor-pointer"
            >
              Customer
            </button>
            <button
              type="button"
              onClick={() => fillDemo('organizer@ticketing.local')}
              className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-mono text-stone-700 cursor-pointer"
            >
              Organizer
            </button>
            <button
              type="button"
              onClick={() => fillDemo('admin@ticketing.local')}
              className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-mono text-stone-700 cursor-pointer"
            >
              Admin
            </button>
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-stone-600">
          New to StageLedger?{' '}
          <Link to="/register" className="font-semibold text-[#C84B31] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
