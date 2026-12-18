import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { extractApiErrorMessage } from '../services/apiClient.js';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
  role: z.enum(['CUSTOMER', 'ORGANIZER']),
});

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', role: 'CUSTOMER' },
  });

  const onSubmit = async (values) => {
    setServerError('');
    try {
      const user = await registerAccount(values);
      toast.success('Account created', `Welcome, ${user.name}`);
      navigate(user.role === 'ORGANIZER' ? '/organizer' : '/', { replace: true });
    } catch (err) {
      setServerError(extractApiErrorMessage(err, 'Registration failed'));
    }
  };

  return (
    <div className="max-w-md mx-auto py-8">
      <div className="bg-[#FFFDF9] border border-stone-200 rounded-2xl p-8 shadow-xs">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#C84B31] font-semibold">
          Join StageLedger
        </p>
        <h1 className="font-display text-4xl text-[#141311] mt-1">Create account</h1>
        <p className="text-sm text-stone-600 mt-1.5">
          Register as a ticket buyer or an event organizer.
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
            <label htmlFor="reg-name" className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-1.5">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              {...register('name')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40 focus:border-[#C84B31]"
              placeholder="Amina Rahman"
            />
            {errors.name && <p className="mt-1 text-xs text-rose-700">{errors.name.message}</p>}
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-1.5">
              Email
            </label>
            <input
              id="reg-email"
              type="email"
              {...register('email')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40 focus:border-[#C84B31]"
              placeholder="amina@example.com"
            />
            {errors.email && <p className="mt-1 text-xs text-rose-700">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-1.5">
              Password
            </label>
            <input
              id="reg-password"
              type="password"
              {...register('password')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40 focus:border-[#C84B31]"
              placeholder="At least 8 characters"
            />
            {errors.password && (
              <p className="mt-1 text-xs text-rose-700">{errors.password.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="reg-role" className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-1.5">
              Account Type
            </label>
            <select
              id="reg-role"
              {...register('role')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#C84B31]/40 focus:border-[#C84B31]"
            >
              <option value="CUSTOMER">Customer (Browse &amp; Book Tickets)</option>
              <option value="ORGANIZER">Organizer (Host Events &amp; View Earnings)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 rounded-xl bg-[#C84B31] text-white text-sm font-semibold hover:bg-[#AE3D26] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-stone-600">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#C84B31] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
