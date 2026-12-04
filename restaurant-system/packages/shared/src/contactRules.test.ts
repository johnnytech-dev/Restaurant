import { describe, expect, it } from 'vitest';
import { addressProblem, emailProblem, mapsUrlProblem, socialUrlProblem } from './contactRules.js';

describe('contact rules', () => {
  it('address: empty is fine (hidden); real addresses pass; placeholders and fragments fail', () => {
    expect(addressProblem('')).toBeNull();
    expect(addressProblem('Plot 12, Kampala Road, Kampala')).toBeNull();
    expect(addressProblem('Update with your restaurant address, Kampala')).toMatch(/real address/);
    expect(addressProblem('12')).toMatch(/full address/);
    expect(addressProblem('x'.repeat(201))).toMatch(/200/);
  });

  it('email', () => {
    expect(emailProblem('onyangojohnsteven@gmail.com')).toBeNull();
    expect(emailProblem('')).toBeNull();
    expect(emailProblem('onyangojohnsteven@gmail')).toMatch(/valid email/);
    expect(emailProblem('hello@example.com')).toMatch(/real email/);
  });

  it('social links must be https, on the right network, to a profile', () => {
    expect(socialUrlProblem('instagram', 'https://www.instagram.com/studiocafe.ug')).toBeNull();
    expect(socialUrlProblem('instagram', 'http://instagram.com/studiocafe')).toMatch(/https/);
    expect(socialUrlProblem('instagram', 'https://www.facebook.com/studiocafe')).toMatch(/^This isn't an Instagram link/);
    expect(socialUrlProblem('instagram', 'https://www.instagram.com/')).toMatch(/profile/);
    expect(socialUrlProblem('facebook', 'https://www.facebook.com/StudioCafeKampala')).toBeNull();
    expect(socialUrlProblem('facebook', 'https://fb.com/studiocafe')).toBeNull();
    expect(socialUrlProblem('tiktok', 'https://www.tiktok.com/@studiocafe')).toBeNull();
    expect(socialUrlProblem('tiktok', 'https://www.tiktok.com/studiocafe')).toMatch(/profile/);
    expect(socialUrlProblem('tiktok', 'https://www.tiktok.com/@yourcafe')).toMatch(/real/);
  });

  it('Google Maps: share links and full Maps URLs pass; other sites fail', () => {
    for (const ok of [
      'https://maps.app.goo.gl/x7Rk2pQe9dFv3',
      'https://goo.gl/maps/x7Rk2pQe9dF',
      'https://g.page/studio-cafe-kampala',
      'https://www.google.com/maps/place/Kampala/@0.3476,32.5825,15z',
      'https://www.google.com/maps/search/?api=1&query=0.3476,32.5825',
      'https://maps.google.com/?q=0.3476,32.5825',
    ]) {
      expect(mapsUrlProblem(ok), ok).toBeNull();
    }
    expect(mapsUrlProblem('https://www.openstreetmap.org/#map=15/0.34/32.58')).toMatch(/isn't a Google Maps link/);
    expect(mapsUrlProblem('maps.app.goo.gl/abc')).toMatch(/https/);
    expect(mapsUrlProblem('https://maps.app.goo.gl/AbCdEf123456')).toMatch(/real link/);
  });
});
