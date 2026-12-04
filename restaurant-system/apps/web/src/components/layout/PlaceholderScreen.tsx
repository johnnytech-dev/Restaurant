import { Link } from 'react-router-dom';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { paths } from '@/lib/paths';

import { t } from '@/i18n';
/** Temporary body for screens that are scaffolded but not built yet (create account, forgot password). */
export function PlaceholderScreen({ title, description }: { title: string; description?: string }) {
  return (
    <AuthLayout title={title} subtitle={description ?? 'This screen is coming soon.'}>
      <Link
        to={paths.login}
        className="flex min-h-[52px] w-full items-center justify-center rounded-button border border-border-strong bg-white px-6 text-base font-semibold text-ink shadow-sm transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-surface"
      >
        {t('placeholderScreen.backToSignIn')}</Link>
    </AuthLayout>
  );
}
