import type { MenuCategory, MenuCategoryId } from '@studio-cafe/shared';
import { getTabId, getTabPanelId, Tabs } from '@/components/ui';

import { t } from '@/i18n';
export const CATEGORY_TABS_ID = 'menu-category';
export const categoryPanelId = getTabPanelId(CATEGORY_TABS_ID);
export const categoryTabId = (id: string) => getTabId(CATEGORY_TABS_ID, id);

interface CategoryTabsProps {
  categories: MenuCategory[];
  value: MenuCategoryId;
  onChange: (id: MenuCategoryId) => void;
}

/** Scrollable pill chips with counts (Starters 4, Mains 4, …). The edges fade so it's clear the row scrolls. */
export function CategoryTabs({ categories, value, onChange }: CategoryTabsProps) {
  return (
    <div className="-mx-1 [mask-image:linear-gradient(to_right,transparent,#000_12px,#000_calc(100%-24px),transparent)]">
      <Tabs
        variant="scroll"
        idPrefix={CATEGORY_TABS_ID}
        aria-label={t('categoryTabs.menuCategories')}
        value={value}
        onChange={onChange}
        className="px-1"
        options={categories.map((c) => ({ value: c.id, label: c.name, count: c.itemCount }))}
      />
    </div>
  );
}
