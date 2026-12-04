/** zod checks for the checkout form. The API repeats every check; these give fast, inline feedback. */
import type { CreateOrderInput, DeliveryAddress, FulfillmentType } from '@studio-cafe/shared';
import { z } from 'zod';
import { phoneProblem, toE164 } from '@/features/auth/auth.schema';

export interface CheckoutValues {
  fulfillmentType: FulfillmentType;
  tableNumber: string;
  line1: string;
  line2: string;
  city: string;
  saveAddress: boolean;
  dialCode: string;
  nationalNumber: string;
}

export type CheckoutField = 'tableNumber' | 'line1' | 'city' | 'phone';

export const tableNumberSchema = (tableCount: number) =>
  z
    .string()
    .trim()
    .min(1, 'Enter your table number')
    .regex(/^\d{1,3}$/, 'Table numbers are numbers only')
    .refine((value) => Number(value) >= 1 && Number(value) <= tableCount, `Choose a table from 1 to ${tableCount}`);

export const deliveryAddressSchema = z.object({
  line1: z.string().trim().min(3, 'Enter a street address').max(120),
  line2: z.string().trim().max(120),
  city: z.string().trim().min(2, 'Enter a city').max(80),
});

const phoneSchema = z
  .object({ dialCode: z.string(), nationalNumber: z.string().trim().min(1, 'Enter a contact phone') })
  .superRefine((v, ctx) => {
    const problem = phoneProblem(v.dialCode, v.nationalNumber);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem, path: ['nationalNumber'] });
  });

export function validateCheckout(
  values: CheckoutValues,
  { tableCount }: { tableCount: number },
): { input: Omit<CreateOrderInput, 'idempotencyKey'> | null; errors: Partial<Record<CheckoutField, string>> } {
  const errors: Partial<Record<CheckoutField, string>> = {};

  if (values.fulfillmentType === 'DINE_IN') {
    const table = tableNumberSchema(tableCount).safeParse(values.tableNumber);
    if (!table.success) errors.tableNumber = table.error.issues[0].message;
  }

  let address: DeliveryAddress | undefined;
  if (values.fulfillmentType === 'DELIVERY') {
    const parsed = deliveryAddressSchema.safeParse(values);
    if (parsed.success) address = { line1: parsed.data.line1, line2: parsed.data.line2 || undefined, city: parsed.data.city };
    else
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as CheckoutField;
        errors[field] ??= issue.message;
      }
  }

  const phone = phoneSchema.safeParse(values);
  if (!phone.success) errors.phone = phone.error.issues[0].message;

  if (Object.keys(errors).length > 0) return { input: null, errors };
  return {
    errors,
    input: {
      fulfillmentType: values.fulfillmentType,
      tableNumber: values.fulfillmentType === 'DINE_IN' ? values.tableNumber.trim() : undefined,
      deliveryAddress: address,
      saveAddress: values.fulfillmentType === 'DELIVERY' ? values.saveAddress : undefined,
      contactPhone: toE164(values.dialCode, values.nationalNumber),
    },
  };
}
