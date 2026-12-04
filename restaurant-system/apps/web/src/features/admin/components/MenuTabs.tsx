/** Dishes | Categories tabs at the top of the menu manager. */
import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { paths } from '@/lib/paths';

export function MenuTabs() {
  return (
    <nav aria-label="Menu manager" className="mb-4 flex gap-1 border-b border-border">
      {[
        { to: paths.adminMenu, label: 'Dishes' },
        { to: paths.adminCategories, label: 'Categories' },
      ].map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          className={({ isActive }) =>
            cn('-mb-px inline-flex min-h-[44px] items-center border-b-2 px-4 text-[15px] font-medium', isActive ? 'border-orange-500 text-ink' : 'border-transparent text-ink-soft hover:text-ink')
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
