import { LogOut, Menu, ShieldCheck, Ticket, User, X, BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { BrandMark } from '../assets/BrandMark.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';

export function Navbar() {
  const { user, isAuthenticated, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    toast.info('Signed out', 'Your session has been closed.');
    navigate('/');
    setMobileOpen(false);
  };

  const navLinkClass = ({ isActive }) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
      isActive ? 'bg-[#141311] text-[#FFFDF9]' : 'text-stone-700 hover:bg-stone-200/60'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/90 bg-[#F6F3EC]/90 backdrop-blur-md">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <Link to="/" className="flex items-center gap-2.5 shrink-0">
          <BrandMark className="w-8 h-8" />
          <div>
            <span className="font-display text-2xl leading-none tracking-tight text-[#141311]">
              StageLedger
            </span>
            <span className="hidden sm:block text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500">
              Box Office
            </span>
          </div>
        </Link>

        <nav className="hidden md:flex items-center gap-1.5">
          <NavLink to="/" end className={navLinkClass}>
            Events
          </NavLink>
          {isAuthenticated && (
            <NavLink to="/my-bookings" className={navLinkClass}>
              <span className="inline-flex items-center gap-1.5">
                <Ticket className="w-4 h-4" />
                My Bookings
              </span>
            </NavLink>
          )}
          {isAuthenticated && (user.role === 'ORGANIZER' || user.role === 'ADMIN') && (
            <NavLink to="/organizer" className={navLinkClass}>
              <span className="inline-flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4" />
                Organizer Studio
              </span>
            </NavLink>
          )}
          {isAuthenticated && user.role === 'ADMIN' && (
            <NavLink to="/admin" className={navLinkClass}>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                Admin
              </span>
            </NavLink>
          )}
        </nav>

        <div className="hidden md:flex items-center gap-3">
          {isAuthenticated ? (
            <>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#FFFDF9] border border-stone-200 text-xs">
                <User className="w-3.5 h-3.5 text-[#C84B31]" />
                <span className="font-semibold text-[#141311] max-w-[140px] truncate">
                  {user.name}
                </span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-200/70 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="px-3.5 py-1.5 rounded-lg text-sm font-medium text-stone-700 hover:bg-stone-200/60"
              >
                Sign in
              </Link>
              <Link
                to="/register"
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-[#C84B31] text-white hover:bg-[#AE3D26] transition-colors"
              >
                Create account
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="md:hidden p-2 rounded-lg text-stone-700 hover:bg-stone-200/70 cursor-pointer"
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-stone-200 bg-[#FFFDF9] px-4 py-4 space-y-2">
          <NavLink to="/" end className={navLinkClass} onClick={() => setMobileOpen(false)}>
            Events
          </NavLink>
          {isAuthenticated && (
            <NavLink
              to="/my-bookings"
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              My Bookings
            </NavLink>
          )}
          {isAuthenticated && (user.role === 'ORGANIZER' || user.role === 'ADMIN') && (
            <NavLink
              to="/organizer"
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              Organizer Studio
            </NavLink>
          )}
          {isAuthenticated && user.role === 'ADMIN' && (
            <NavLink to="/admin" className={navLinkClass} onClick={() => setMobileOpen(false)}>
              Admin Console
            </NavLink>
          )}
          <div className="pt-3 border-t border-stone-200 flex items-center justify-between gap-2">
            {isAuthenticated ? (
              <>
                <span className="text-xs font-medium text-stone-700">
                  {user.name} ({user.role})
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold cursor-pointer"
                >
                  Logout
                </button>
              </>
            ) : (
              <div className="flex gap-2 w-full">
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center py-2 rounded-lg border border-stone-300 text-sm font-medium"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center py-2 rounded-lg bg-[#C84B31] text-white text-sm font-semibold"
                >
                  Register
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
