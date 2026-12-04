import { getStatusLabel, isFinalStatus, type FulfillmentType, type OrderStatus } from '@studio-cafe/shared';
import { Badge, type BadgeVariant } from '@/components/ui';

const VARIANT: Record<OrderStatus, BadgeVariant> = {
  PENDING_PAYMENT: 'warning',
  CONFIRMED: 'info',
  PREPARING: 'orange',
  READY: 'success',
  COMPLETED: 'neutral',
  CANCELLED: 'neutral',
};

/** Status pill with a dot for orders still in progress. The label always carries the meaning. */
export function OrderStatusBadge({ status, fulfillmentType }: { status: OrderStatus; fulfillmentType: FulfillmentType }) {
  return (
    <Badge variant={VARIANT[status]} dot={!isFinalStatus(status)}>
      {getStatusLabel(status, fulfillmentType)}
    </Badge>
  );
}

/** Left accent bar colour on order cards, by status. */
export const STATUS_BAR: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'bg-warning',
  CONFIRMED: 'bg-info',
  PREPARING: 'bg-orange-500',
  READY: 'bg-success',
  COMPLETED: 'bg-border-strong',
  CANCELLED: 'bg-border',
};
