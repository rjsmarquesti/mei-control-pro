/** @type {import('next').NextConfig} */
import withPWA from 'next-pwa';
import defaultCache from 'next-pwa/cache.js';

// O cache 'apis' guardava GET de /api/* por 24h sem separar usuários: em aparelho
// compartilhado, dados financeiros do usuário anterior poderiam reaparecer sem rede.
const runtimeCaching = defaultCache.filter((rule) => rule.options?.cacheName !== 'apis');

const securityHeaders = [
  { key: 'X-DNS-Prefetch-Control',  value: 'on' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Frame-Options',          value: 'SAMEORIGIN' },
  { key: 'X-Content-Type-Options',   value: 'nosniff' },
  { key: 'Referrer-Policy',          value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy',       value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'X-XSS-Protection',        value: '1; mode=block' },
  // CSP conservador — fonts.googleapis/gstatic (Google Fonts, app/globals.css) e
  // n8n.divulgabr.com.br (fetch direto do client em app/captacao/page.tsx) liberados
  // explicitamente; nenhum outro script/fetch externo encontrado no app.
  // 'unsafe-inline' em script-src é obrigatório: o App Router entrega os dados da página
  // em <script> inline (sem isso login/dashboard não hidratam) e a landing usa onclick.
  // Remover só com nonce via middleware, testado em navegador real.
  { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https://n8n.divulgabr.com.br; frame-ancestors 'self';" },
]

const nextConfig = {
  output: 'standalone',
  // Executa instrumentation.ts ao subir o servidor (agendador das exclusões LGPD).
  experimental: { instrumentationHook: true },
  images: {
    // Otimizador desligado: o Next 14 não recebe mais correções e as falhas críticas de
    // execução remota (GHSA-2464-fhr4-w9xw, GHSA-2xp9-vwfh-vxw4) estão nele. O app só usa
    // next/image com /logo.svg, que já era servido sem otimização. Religar só no Next >= 16.
    unoptimized: true,
    remotePatterns: [
      { protocol: 'https', hostname: 'app.sismeipro.com.br' },
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ]
  },
}

export default withPWA({
  dest: 'public',
  register: true,
  skipWaiting: true,
  disable: process.env.NODE_ENV === 'development',
  runtimeCaching,
  buildExcludes: [/middleware-manifest\.json$/],
})(nextConfig)
