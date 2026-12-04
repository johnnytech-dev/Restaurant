/** Web-only types. Domain types come from @studio-cafe/shared. */
export type { AuthSession, AuthUser, FulfillmentType, OrderStatus, PaymentMethod, Role } from '@studio-cafe/shared';

/** Router state passed from the login screen to /verify-otp. */
export interface VerifyOtpRouteState {
  phone: string; // E.164
  rememberDevice: boolean;
  /** Epoch ms when the code was sent; countdowns are measured from here so they survive a reload. */
  sentAt: number;
  expiresInSec: number;
  resendInSec: number;
  /** Dine-in table from ?table=, carried through to the menu. */
  table?: string | null;
  /** Where to go after sign-in (e.g. a staff page that required it). Defaults to the menu. */
  returnTo?: string | null;
}

/** Router state for /login. */
export interface LoginRouteState {
  /** Prefills the phone field (e.g. after "Change number"). E.164. */
  phone?: string;
  /** Where to go after sign-in. */
  returnTo?: string | null;
  /** Set by route guards: the page that needed sign-in. */
  from?: { pathname: string; search?: string };
}

/** Router state used when a guest skips sign-in. */
export interface GuestRouteState {
  guest: true;
}
