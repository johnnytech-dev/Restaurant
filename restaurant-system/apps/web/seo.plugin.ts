/**
 * SEO files for the public site:
 *  - replaces %SITE_URL% in index.html (canonical, Open Graph and Twitter tags) and %BRAND_NAME%
 *    (title, description, share tags) with BRAND.name from packages/shared/src/brand.ts;
 *  - serves /robots.txt and /sitemap.xml in development and writes them into the build.
 *
 * Set VITE_SITE_URL in the repo-root .env to your real domain, e.g. https://studiocafe.com
 * (no trailing slash). Until then a placeholder domain is used.
 */
import { BRAND } from '@studio-cafe/shared';
import type { Plugin } from 'vite';

export const PLACEHOLDER_SITE_URL = 'https://www.example.com';

/** Pages search engines may index. Everything else (cart, checkout, payment, orders, kitchen, admin) is noindex. */
export const PUBLIC_PATHS = ['/', '/menu', '/terms', '/privacy', '/refunds', '/contact', '/faq'];

/** Never crawl the app's private areas or the API. */
const DISALLOW = ['/cart', '/checkout', '/payment/', '/orders', '/kitchen', '/admin', '/rider', '/api/'];

export function robotsTxt(siteUrl: string): string {
  return `User-agent: *\n${DISALLOW.map((p) => `Disallow: ${p}`).join('\n')}\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`;
}

export function sitemapXml(siteUrl: string, today = new Date().toISOString().slice(0, 10)): string {
  const urls = PUBLIC_PATHS.map(
    (p) => `  <url>\n    <loc>${siteUrl}${p === '/' ? '/' : p}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${p === '/menu' ? 'daily' : 'monthly'}</changefreq>\n  </url>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function seoPlugin(siteUrlFromEnv: string | undefined): Plugin {
  const siteUrl = (siteUrlFromEnv || PLACEHOLDER_SITE_URL).replace(/\/+$/, '');
  return {
    name: 'studio-cafe-seo',
    // 'pre': replace before Vite parses the HTML (it validates URLs, and %SITE_URL% is not a valid one).
    transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%SITE_URL%', siteUrl).replaceAll('%BRAND_NAME%', BRAND.name) },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/robots.txt') {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(robotsTxt(siteUrl));
        } else if (req.url === '/sitemap.xml') {
          res.setHeader('Content-Type', 'application/xml; charset=utf-8');
          res.end(sitemapXml(siteUrl));
        } else next();
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(siteUrl) });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(siteUrl) });
    },
  };
}
