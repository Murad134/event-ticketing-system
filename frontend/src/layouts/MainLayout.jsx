import { Outlet } from 'react-router-dom';
import { Navbar } from '../components/Navbar.jsx';
import { ToastViewport } from '../components/ToastViewport.jsx';

export function MainLayout() {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-stone-200/80 py-6 text-center text-xs text-stone-500">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>StageLedger Event Ticketing — Atomic seat holds &amp; transparent earnings</span>
          <span className="font-mono">10-minute reservation hold · 10% platform fee</span>
        </div>
      </footer>
      <ToastViewport />
    </div>
  );
}
