import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

interface AppIdentityFile {
  appName: string;
  devAppName: string;
  shortName: string;
  devShortName: string;
  titleSubtitle: string;
  description: string;
  manifestDescription: string;
  lang: string;
  theme: {
    themeColor: string;
    backgroundColor: string;
    accentColor: string;
    accentPreset?: string;
  };
}

const ROOT_DIR = import.meta.dirname;

function loadAppIdentity(): AppIdentityFile {
  const raw = fs.readFileSync(path.resolve(ROOT_DIR, 'app.identity.json'), 'utf8');
  return JSON.parse(raw) as AppIdentityFile;
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function resolveBasePath(): string {
  if (process.env.VITE_BASE_PATH) {
    const raw = process.env.VITE_BASE_PATH.trim();
    if (raw === './' || raw === '.') return './';
    const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
    return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
  }
  return '/';
}

function resolveAppVersion(): string {
  try {
    const pkgRaw = fs.readFileSync(path.resolve(ROOT_DIR, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { version?: string };
    return pkg.version && pkg.version !== '0.0.0' ? pkg.version : '1.5.2';
  } catch {
    return '1.5.2';
  }
}

export default defineConfig(({command}) => {
  const base = resolveBasePath();
  const appVersion = resolveAppVersion();
  const identity = loadAppIdentity();
  const isDevServe = command === 'serve';
  const fullTitle = `${isDevServe ? identity.devAppName : identity.appName} — ${identity.titleSubtitle}`;
  const appleTitle = isDevServe ? identity.devShortName : identity.shortName;

  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Keep index.html title, meta description, OpenGraph, and theme colors
      // synchronized automatically from app.identity.json.
      {
        name: 'sync-html-identity',
        transformIndexHtml(html: string): string {
          return html
            .replace(/<html lang="[^"]*">/i, `<html lang="${escapeHtmlAttr(identity.lang)}">`)
            .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlAttr(fullTitle)}</title>`)
            .replace(
              /<meta name="description" content="[^"]*"\s*\/>/i,
              `<meta name="description" content="${escapeHtmlAttr(identity.description)}" />`
            )
            .replace(
              /<meta property="og:title" content="[^"]*"\s*\/>/i,
              `<meta property="og:title" content="${escapeHtmlAttr(fullTitle)}" />`
            )
            .replace(
              /<meta property="og:description" content="[^"]*"\s*\/>/i,
              `<meta property="og:description" content="${escapeHtmlAttr(identity.description)}" />`
            )
            .replace(
              /<meta name="theme-color" content="[^"]*"\s*\/>/i,
              `<meta name="theme-color" content="${escapeHtmlAttr(identity.theme.themeColor)}" />`
            )
            .replace(
              /<meta name="apple-mobile-web-app-title" content="[^"]*"\s*\/>/i,
              `<meta name="apple-mobile-web-app-title" content="${escapeHtmlAttr(appleTitle)}" />`
            );
        },
      },
      {
        name: 'emit-version-json',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const urlPath = (req.url ?? '').split('?')[0];
            if (urlPath === '/version.json' || urlPath.endsWith('/version.json')) {
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
              res.end(JSON.stringify({ version: appVersion, buildId: 'dev' }));
              return;
            }
            next();
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(ROOT_DIR, 'dist');
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.join(distDir, 'version.json'),
              JSON.stringify({ version: appVersion, buildId: String(Date.now()) })
            );
          }
        },
      },
      VitePWA({
        registerType: 'prompt',
        manifest: {
          id: base,
          name: isDevServe
            ? `${identity.devAppName} — ${identity.titleSubtitle}`
            : `${identity.appName} — ${identity.titleSubtitle}`,
          short_name: isDevServe ? identity.devShortName : identity.shortName,
          description: identity.manifestDescription,
          theme_color: identity.theme.themeColor,
          background_color: identity.theme.backgroundColor,
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: base,
          scope: base,
          lang: identity.lang,
          icons: [
            {
              src: `${base}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/version.json'],
          navigateFallbackDenylist: [/\/version\.json(\?.*)?$/],
          runtimeCaching: [
            {
              urlPattern: /\/version\.json(\?.*)?$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(ROOT_DIR, 'dist');
          const srcAssets = path.resolve(ROOT_DIR, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          if (process.env.VITE_GITHUB_PAGES === 'true') {
            const distIndex = path.join(distDir, 'index.html');
            if (fs.existsSync(distIndex)) {
              fs.copyFileSync(distIndex, path.join(distDir, '404.html'));
              fs.writeFileSync(path.join(distDir, '.nojekyll'), '');
            }
          }
        },
      },
    ],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-firebase',
                test: /[\\/]node_modules[\\/](firebase|@firebase)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-react',
                test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 15,
              },
              {
                name: 'vendor-icons',
                test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
