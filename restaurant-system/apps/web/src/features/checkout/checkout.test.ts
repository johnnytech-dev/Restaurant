import { describe, expect, it } from 'vitest';
import { validateCheckout, type CheckoutValues } from './checkout.schema';
import { DECLINED_TEST_CARD, detectBrand, formatCardNumber, isCardValid, luhnValid, tokenizeCard, validateCard } from './services/cardTokenizer';

const base: CheckoutValues = {
  fulfillmentType: 'DINE_IN',
  tableNumber: '4',
  line1: '',
  line2: '',
  city: '',
  saveAddress: false,
  dialCode: '+1',
  nationalNumber: '555 019 2834',
};
const check = (patch: Partial<CheckoutValues>) => validateCheckout({ ...base, ...patch }, { tableCount: 20 });

describe('checkout validation', () => {
  it('accepts a valid dine-in order and normalizes the phone to E.164', () => {
    expect(check({}).input).toEqual({
      fulfillmentType: 'DINE_IN',
      tableNumber: '4',
      deliveryAddress: undefined,
      saveAddress: undefined,
      contactPhone: '+15550192834',
    });
  });

  it.each([
    ['', 'Enter your table number'],
    ['0', 'Choose a table from 1 to 20'],
    ['21', 'Choose a table from 1 to 20'],
    ['A4', 'Table numbers are numbers only'],
  ])('table "%s" -> %s', (tableNumber, message) => {
    expect(check({ tableNumber }).errors.tableNumber).toBe(message);
  });

  it('ignores the table for pickup', () => {
    expect(check({ fulfillmentType: 'PICKUP', tableNumber: '' }).input?.tableNumber).toBeUndefined();
  });

  it('delivery needs a street address and a city', () => {
    const { errors } = check({ fulfillmentType: 'DELIVERY' });
    expect(errors).toMatchObject({ line1: 'Enter a street address', city: 'Enter a city' });
    const ok = check({ fulfillmentType: 'DELIVERY', line1: '12 Rue Cler', line2: 'Apt 3', city: 'Paris', saveAddress: true });
    expect(ok.input).toMatchObject({ deliveryAddress: { line1: '12 Rue Cler', line2: 'Apt 3', city: 'Paris' }, saveAddress: true });
  });

  it.each([
    ['', 'Enter a contact phone'],
    ['12', 'Enter a valid phone number'],
  ])('phone "%s" -> %s', (nationalNumber, message) => {
    expect(check({ nationalNumber }).errors.phone).toBe(message);
  });
});

describe('card validation', () => {
  const now = new Date('2026-11-24T12:00:00Z');
  const card = { number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123', name: 'Ama Mensah' };

  it('checks the Luhn digit', () => {
    expect(luhnValid('4242424242424242')).toBe(true);
    expect(luhnValid('4242424242424241')).toBe(false);
    expect(validateCard({ ...card, number: '4242 4242 4242 4241' }, now).number).toBe('Check your card number');
  });

  it('needs a future expiry', () => {
    expect(validateCard({ ...card, expiry: '10/26' }, now).expiry).toBe('This card has expired');
    expect(validateCard({ ...card, expiry: '11/26' }, now).expiry).toBeUndefined(); // valid through the end of the month
    expect(validateCard({ ...card, expiry: '12/26' }, now).expiry).toBeUndefined();
    expect(validateCard({ ...card, expiry: '13/30' }, now).expiry).toBe('Enter the expiry date as MM/YY');
  });

  it('needs a 3-4 digit CVC and a name', () => {
    expect(validateCard({ ...card, cvc: '12' }, now).cvc).toBeDefined();
    expect(validateCard({ ...card, cvc: '1234' }, now).cvc).toBeUndefined();
    expect(validateCard({ ...card, name: '' }, now).name).toBe('Enter the name on the card');
    expect(isCardValid(card, now)).toBe(true);
  });

  it('formats and detects the brand', () => {
    expect(formatCardNumber('4242424242424242')).toBe('4242 4242 4242 4242');
    expect(formatCardNumber('378282246310005')).toBe('3782 822463 10005');
    expect(detectBrand('5555 5555 5555 4444')).toBe('mastercard');
  });

  it('tokenizes without exposing the number, and the decline card becomes tok_fail', async () => {
    const { token } = await tokenizeCard(card);
    expect(token).toMatch(/^tok_visa_4242_[0-9a-f]+$/);
    expect(token).not.toContain('42424242');
    expect((await tokenizeCard({ ...card, number: DECLINED_TEST_CARD })).token).toBe('tok_fail');
  });
});
