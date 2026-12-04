import { Mail, Smartphone } from 'lucide-react';
import { getTabId, getTabPanelId, Tabs, type TabOption } from '@/components/ui';

import { t } from '@/i18n';
export type LoginMethod = 'phone' | 'email';

export const LOGIN_TABS_ID = 'login-method';
export const loginPanelId = getTabPanelId(LOGIN_TABS_ID);
export const loginTabId = (method: LoginMethod) => getTabId(LOGIN_TABS_ID, method);

const options: readonly TabOption<LoginMethod>[] = [
  { value: 'phone', label: 'Phone', icon: <Smartphone className="h-4 w-4" aria-hidden="true" /> },
  { value: 'email', label: 'Email', icon: <Mail className="h-4 w-4" aria-hidden="true" /> },
];

interface LoginTabsProps {
  value: LoginMethod;
  onChange: (method: LoginMethod) => void;
}

/** Phone / Email switch on the login screen. */
export function LoginTabs({ value, onChange }: LoginTabsProps) {
  return (
    <Tabs
      idPrefix={LOGIN_TABS_ID}
      aria-label={t('loginTabs.signInWith')}
      options={options}
      value={value}
      onChange={onChange}
    />
  );
}
