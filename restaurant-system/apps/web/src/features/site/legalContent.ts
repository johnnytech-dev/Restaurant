
import { BRAND } from '@studio-cafe/shared';/**
 * Starter templates for the legal pages, in plain English. They are NOT legal advice: have a lawyer review
 * them before launch. {{TOKENS}} are filled from restaurant settings where possible; the rest stay visible
 * (highlighted) until you replace them here: LEGAL_ENTITY_NAME, JURISDICTION, EFFECTIVE_DATE,
 * DATA_RETENTION_PERIOD, REFUND_WINDOW.
 */
export type LegalBlock = { h2: string } | { p: string } | { ul: string[] };

export interface LegalDocument {
  title: string;
  lead: string;
  description: string;
  blocks: LegalBlock[];
}

export const TERMS: LegalDocument = {
  title: 'Terms of service',
  lead: 'The rules for ordering from {{COMPANY_NAME}} online. Last updated {{EFFECTIVE_DATE}}.',
  description: `How ordering, pricing, payment and cancellations work when you order from ${BRAND.name} online.`,
  blocks: [
    { h2: 'Who we are' },
    { p: 'This website and ordering service are run by {{LEGAL_ENTITY_NAME}}, trading as {{COMPANY_NAME}}, at {{ADDRESS}}. You can reach us at {{CONTACT_EMAIL}} or {{CONTACT_PHONE}}.' },
    { p: 'By placing an order you agree to these terms. If you do not agree, please do not use the service.' },
    { h2: 'Ordering' },
    {
      ul: [
        'You can order for dine-in at your table, for pickup, or for delivery where we offer it.',
        'Your order is confirmed once payment succeeds, or once you choose to pay at the counter or on delivery where that is offered.',
        'We may decline or cancel an order, for example when an item has sold out, the kitchen has closed, or a delivery address is outside our area. If that happens after you have paid, we refund you.',
        'Please check your order, table number, address and phone number before you pay.',
      ],
    },
    { h2: 'Prices and taxes' },
    {
      ul: [
        'Prices are shown in Ugandan shillings (UGX) and include the item price before tax.',
        'Tax and any service or delivery fee are shown separately in your cart and on your receipt before you pay.',
        'We may change menu prices at any time. The price you pay is the one shown when you place your order.',
      ],
    },
    { h2: 'Payment' },
    {
      ul: [
        'We accept the payment methods shown at checkout, such as card and mobile money.',
        'Card details are handled by our payment provider. We do not see or store your full card number.',
        'An unpaid order may be cancelled automatically after a short time.',
      ],
    },
    { h2: 'Cancellations and refunds' },
    { p: 'You can cancel an order until the kitchen starts preparing it. See our refund policy for what happens when something goes wrong with your order.' },
    { h2: 'Allergies and dietary needs' },
    { p: 'Dietary labels such as vegan or gluten-free are given in good faith, but our kitchen handles common allergens. If you have an allergy, tell our staff or contact us before ordering.' },
    { h2: 'Your account' },
    { p: 'Keep your phone and sign-in details to yourself. You are responsible for orders placed from your account.' },
    { h2: 'Changes to these terms' },
    { p: 'We may update these terms. The date at the top shows the latest version. Orders already placed follow the terms that applied when you ordered.' },
    { h2: 'Governing law' },
    { p: 'These terms are governed by the laws of {{JURISDICTION}}.' },
    { h2: 'Contact' },
    { p: 'Questions about these terms? Contact us at {{CONTACT_EMAIL}} or {{CONTACT_PHONE}}.' },
  ],
};

export const PRIVACY: LegalDocument = {
  title: 'Privacy policy',
  lead: 'What personal data {{COMPANY_NAME}} collects, why, and the choices you have. Last updated {{EFFECTIVE_DATE}}.',
  description: `What personal data ${BRAND.name} collects when you order, how it is used, how long it is kept and how to contact us.`,
  blocks: [
    { h2: 'Who is responsible for your data' },
    { p: '{{LEGAL_ENTITY_NAME}}, trading as {{COMPANY_NAME}}, {{ADDRESS}}. Contact: {{CONTACT_EMAIL}}.' },
    { h2: 'What we collect' },
    {
      ul: [
        'Your phone number, used to sign in with a one-time code and to send order updates.',
        'Your name and email address, if you give them to us.',
        'Delivery addresses you enter or choose to save.',
        'Your order history: what you ordered, when, the amount, and the payment method type (for example "Visa ending in 4242"). We never store full card numbers.',
        'Messages you send us through the contact form.',
        'Basic technical data needed to run the service securely, such as your IP address in our server logs.',
      ],
    },
    { h2: 'How we use it' },
    {
      ul: [
        'To take, prepare, deliver and confirm your orders.',
        'To send you updates about your order by text message.',
        'To answer your questions and handle refunds or complaints.',
        'To keep the service secure and prevent fraud, for example by limiting how often a sign-in code can be requested.',
        'To meet our legal and accounting obligations.',
      ],
    },
    { p: 'We do not sell your personal data.' },
    { h2: 'Who we share it with' },
    { p: 'Only with service providers that help us run the service, such as our payment provider, text message provider and hosting provider, and only as much as they need to do that job. We may also share data when the law requires it.' },
    { h2: 'How long we keep it' },
    { p: 'We keep order and payment records for {{DATA_RETENTION_PERIOD}}, or longer if the law requires it. Contact messages are kept for as long as we need them to answer you. You can ask us to delete your account at any time.' },
    { h2: 'Cookies and local storage' },
    { p: 'We use only what the service needs to work: a sign-in session, a cookie that keeps a guest cart together, and storage in your browser that remembers your cart and preferences. We do not use advertising cookies.' },
    { h2: 'Your choices and rights' },
    { p: 'You can ask us for a copy of your data, to correct it, or to delete it, subject to records we must keep by law. Contact us at {{CONTACT_EMAIL}}. Depending on where you live, you may also have the right to complain to your data protection authority.' },
    { h2: 'Changes' },
    { p: 'We will update this policy when our practices change. The date at the top shows the latest version.' },
  ],
};

export const REFUNDS: LegalDocument = {
  title: 'Refund policy',
  lead: 'What happens when an order is cancelled, sold out or not right. Last updated {{EFFECTIVE_DATE}}.',
  description: `How cancellations and refunds work at ${BRAND.name}, including sold-out and wrong items.`,
  blocks: [
    { h2: 'Cancelling an order' },
    {
      ul: [
        'You can cancel from the order tracking screen until the kitchen starts preparing your food.',
        'If you paid online, a cancelled order is refunded in full to the payment method you used.',
        'Unpaid orders are cancelled automatically after a short time, and nothing is charged.',
      ],
    },
    { h2: 'Sold-out items' },
    { p: 'If an item sells out after you order, we will let you know. We refund the price of anything we cannot make, or the whole order if you prefer.' },
    { h2: 'Wrong or missing items' },
    { p: 'If something is wrong or missing, please tell our staff straight away, or contact us within {{REFUND_WINDOW}} with your order number. We will replace the item or refund it.' },
    { h2: 'Quality concerns' },
    { p: 'If you are not happy with your food, tell us while you are with us so we can put it right. For delivery and pickup orders, contact us within {{REFUND_WINDOW}}.' },
    { h2: 'How refunds are paid' },
    {
      ul: [
        'Refunds go back to the payment method you used: card or mobile money.',
        'Card refunds usually appear within a few working days, depending on your bank. Mobile money refunds are usually faster.',
        'Pay-at-counter and cash payments are refunded in person.',
      ],
    },
    { h2: 'Contact' },
    { p: 'Have your order number ready (for example #SC-8001) and contact us at {{CONTACT_EMAIL}} or {{CONTACT_PHONE}}.' },
  ],
};
