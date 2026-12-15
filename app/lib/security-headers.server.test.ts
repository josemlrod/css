import { describe, expect, it } from 'vitest';

import { securityHeaders } from './security-headers.server';

async function headersFor(path: string) {
  const response = (await securityHeaders(
    { request: new Request(`https://example.com${path}`) } as never,
    async () => new Response('ok'),
  )) as Response;

  return response.headers;
}

describe('securityHeaders', () => {
  it('forbids framing everywhere and keeps private pages out of caches, referrers, and search', async () => {
    const tour = await headersFor('/tour/film-locations');

    expect(tour.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(tour.get('Cache-Control')).toBeNull();

    for (const path of ['/manage/b1?token=t', '/checkout/success/c1', '/admin', '/admin.data']) {
      const headers = await headersFor(path);

      expect(headers.get('X-Frame-Options')).toBe('DENY');
      expect(headers.get('Cache-Control')).toBe('private, no-store');
      expect(headers.get('Referrer-Policy')).toBe('same-origin');
      expect(headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    }
  });
});
