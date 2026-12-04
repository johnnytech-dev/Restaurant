import type { FulfillmentType } from '@studio-cafe/shared';
import { Bike, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import { SegmentedControl } from '@/components/ui';

import { t } from '@/i18n';
interface FulfillmentSelectorProps {
  value: FulfillmentType;
  onChange: (value: FulfillmentType) => void;
  table?: string | null;
}

/** Dine-in / Pickup / Delivery on the Bag screen (same control as Checkout). */
export function FulfillmentSelector({ value, onChange, table }: FulfillmentSelectorProps) {
  return (
    <div>
      <SegmentedControl
        name="bag-fulfillment"
        legend={t('fulfillmentSelector.howDoYouWantYour')}
        value={value}
        onChange={onChange}
        options={[
          { value: 'DINE_IN', label: 'Dine-in', icon: UtensilsCrossed },
          { value: 'PICKUP', label: 'Pickup', icon: ShoppingBag },
          { value: 'DELIVERY', label: 'Delivery', icon: Bike },
        ]}
      />
      <p className="mt-2 text-small text-ink-soft" aria-live="polite">
        {value === 'DINE_IN' && (table ? `We'll bring it to Table ${table}.` : t('fulfillmentSelector.weLlBringItTo'))}
        {value === 'PICKUP' && 'Collect at the counter.'}
        {value === 'DELIVERY' && "You'll add your address at checkout."}
      </p>
    </div>
  );
}
