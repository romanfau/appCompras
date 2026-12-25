/**
 * ============================================================================
 * DYNAMIC ACCENT-SYNCED APP ICON & PWA MANIFEST ENGINE
 * ============================================================================
 * Recolors the app's base `/icon.svg` with the selected accent color so:
 * 1. The browser tab favicon updates immediately across Chromium, Safari, and
 *    Firefox by removing all static `link[rel="icon"]` tags (including
 *    `/favicon.ico`) and mounting fresh SVG + PNG `<link rel="icon">` nodes.
 * 2. iOS `apple-touch-icon` (180x180 PNG) updates immediately for new Home
 *    Screen installs.
 * 3. A dynamic Blob Web App Manifest with 192x192, 512x512, and 512x512
 *    maskable PNGs (10% safe-zone padding) is attached so browsers that
 *    support dynamic manifests pick up the tinted icon when reinstalling.
 *
 * When reset to the default accent preset, all original static links are
 * restored cleanly and temporary Blob URLs are revoked.
 */

interface OriginalIconLinkSpec {
  rel: string;
  href: string;
  type?: string;
  sizes?: string;
}

let cachedBaseSvg: string | null = null;
let cachedStaticManifest: Record<string, unknown> | null = null;
let originalIconLinks: OriginalIconLinkSpec[] | null = null;
let originalAppleTouchSpec: OriginalIconLinkSpec | null = null;
let originalManifestHref: string | null = null;
let activeManifestBlobUrl: string | null = null;
let applySequence = 0;

function resolveBaseUrl(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL;
  if (!base || base === './') return '/';
  return base.endsWith('/') ? base : `${base}/`;
}

function captureOriginalLinks(): void {
  if (typeof document === 'undefined') return;
  const base = resolveBaseUrl();

  if (originalIconLinks === null) {
    const existingIcons = Array.from(
      document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]')
    );
    originalIconLinks =
      existingIcons.length > 0
        ? existingIcons.map((link) => ({
            rel: link.getAttribute('rel') || 'icon',
            href: link.getAttribute('href') || `${base}icon.svg`,
            type: link.getAttribute('type') || undefined,
            sizes: link.getAttribute('sizes') || undefined,
          }))
        : [
            { rel: 'icon', href: `${base}favicon.ico`, sizes: 'any' },
            { rel: 'icon', href: `${base}pwa-192x192.png`, type: 'image/png', sizes: '192x192' },
            { rel: 'icon', href: `${base}icon.svg`, type: 'image/svg+xml' },
          ];
  }

  if (originalAppleTouchSpec === null) {
    const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    originalAppleTouchSpec = {
      rel: 'apple-touch-icon',
      href: appleIcon?.getAttribute('href') ?? `${base}apple-touch-icon.png`,
      sizes: appleIcon?.getAttribute('sizes') ?? '180x180',
    };
  }

  if (originalManifestHref === null) {
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    originalManifestHref =
      manifestLink?.getAttribute('href') ?? `${base}manifest.webmanifest`;
  }
}

function revokeDynamicManifestUrl(): void {
  if (activeManifestBlobUrl) {
    try {
      URL.revokeObjectURL(activeManifestBlobUrl);
    } catch {
      // Ignore cleanup errors
    }
    activeManifestBlobUrl = null;
  }
}

function appendLinkElement(spec: OriginalIconLinkSpec): void {
  const link = document.createElement('link');
  link.rel = spec.rel;
  if (spec.type) link.type = spec.type;
  if (spec.sizes) link.setAttribute('sizes', spec.sizes);
  link.href = spec.href;
  document.head.appendChild(link);
}

/**
 * Replaces every `link[rel="icon"]` (including `/favicon.ico`) with fresh DOM
 * nodes so Chromium, Firefox, and Safari repaint the browser tab immediately.
 */
function replaceFaviconLinks(specs: readonly OriginalIconLinkSpec[]): void {
  document
    .querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]')
    .forEach((node) => node.remove());
  specs.forEach((spec) => appendLinkElement(spec));
}

function replaceAppleTouchIcon(spec: OriginalIconLinkSpec): void {
  document.querySelectorAll('link[rel="apple-touch-icon"]').forEach((node) => node.remove());
  appendLinkElement(spec);
}

async function loadBaseIconSvg(): Promise<string | null> {
  if (cachedBaseSvg !== null) return cachedBaseSvg;
  try {
    const base = resolveBaseUrl();
    const res = await fetch(`${base}icon.svg`, { cache: 'force-cache' });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text.includes('<svg')) return null;
    cachedBaseSvg = text;
    return cachedBaseSvg;
  } catch {
    return null;
  }
}

async function loadStaticManifest(): Promise<Record<string, unknown> | null> {
  if (cachedStaticManifest !== null) return cachedStaticManifest;
  if (!originalManifestHref || originalManifestHref.startsWith('blob:')) return null;
  try {
    const res = await fetch(originalManifestHref, { cache: 'no-cache' });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    cachedStaticManifest = json;
    return cachedStaticManifest;
  } catch {
    return null;
  }
}

/**
 * Replaces the primary brand hex color inside the base icon SVG and ensures
 * explicit width/height attributes for reliable cross-browser canvas drawing.
 */
export function recolorIconSvg(svgText: string, accentHex: string): string {
  const rectFillMatch = svgText.match(/<rect[^>]*\bfill="(#[0-9a-fA-F]{6})"/i);
  const baseHex =
    rectFillMatch && rectFillMatch[1].toUpperCase() !== '#FFFFFF'
      ? rectFillMatch[1]
      : '#15803D';
  const escaped = baseHex.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let nextSvg = svgText.replace(new RegExp(escaped, 'gi'), accentHex);
  if (!/<svg[^>]*\bwidth=/i.test(nextSvg)) {
    nextSvg = nextSvg.replace(/<svg\b/i, '<svg width="512" height="512"');
  }
  return nextSvg;
}

function svgToDataUrl(svgText: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
}

function rasterizeSvgToPng(
  svgText: string,
  size: number,
  options?: { maskableBg?: string }
): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          if (options?.maskableBg) {
            // Full-bleed solid accent backdrop with 10% safe-zone margin for Android maskable cropping
            ctx.fillStyle = options.maskableBg;
            ctx.fillRect(0, 0, size, size);
            const inset = Math.round(size * 0.1);
            const innerSize = size - inset * 2;
            ctx.drawImage(img, inset, inset, innerSize, innerSize);
          } else {
            ctx.clearRect(0, 0, size, size);
            ctx.drawImage(img, 0, 0, size, size);
          }
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = svgToDataUrl(svgText);
    } catch {
      resolve(null);
    }
  });
}

function restoreStaticIconsAndManifest(): void {
  if (typeof document === 'undefined') return;
  captureOriginalLinks();
  revokeDynamicManifestUrl();
  if (originalIconLinks) {
    replaceFaviconLinks(originalIconLinks);
  }
  if (originalAppleTouchSpec) {
    replaceAppleTouchIcon(originalAppleTouchSpec);
  }
  if (originalManifestHref) {
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink && manifestLink.getAttribute('href') !== originalManifestHref) {
      manifestLink.href = originalManifestHref;
    }
  }
}

/**
 * Synchronizes the browser favicon, iOS `apple-touch-icon`, and dynamic PWA
 * manifest icons with the active accent color. Safe to call in SSR/Node tests.
 */
export async function syncDynamicAppIcon(
  accentHex: string,
  isDefaultPreset: boolean
): Promise<void> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const seq = ++applySequence;
  captureOriginalLinks();

  if (isDefaultPreset) {
    restoreStaticIconsAndManifest();
    return;
  }

  const baseSvg = await loadBaseIconSvg();
  if (!baseSvg || seq !== applySequence) return;

  const tintedSvg = recolorIconSvg(baseSvg, accentHex);
  const svgDataUrl = svgToDataUrl(tintedSvg);

  // 1. Replace all static icon links (including /favicon.ico) so browser tab updates immediately
  replaceFaviconLinks([{ rel: 'icon', href: svgDataUrl, type: 'image/svg+xml' }]);

  // 2. Rasterize PNG variants for crisp tab favicon fallback, iOS Home Screen & PWA reinstall manifest
  const [png32, png180, png192, png512, pngMaskable512] = await Promise.all([
    rasterizeSvgToPng(tintedSvg, 32),
    rasterizeSvgToPng(tintedSvg, 180),
    rasterizeSvgToPng(tintedSvg, 192),
    rasterizeSvgToPng(tintedSvg, 512),
    rasterizeSvgToPng(tintedSvg, 512, { maskableBg: accentHex }),
  ]);

  if (seq !== applySequence) return;

  const nextIcons: OriginalIconLinkSpec[] = [
    { rel: 'icon', href: svgDataUrl, type: 'image/svg+xml' },
  ];
  if (png32) {
    nextIcons.push({ rel: 'icon', href: png32, type: 'image/png', sizes: '32x32' });
  }
  if (png192) {
    nextIcons.push({ rel: 'icon', href: png192, type: 'image/png', sizes: '192x192' });
  }
  replaceFaviconLinks(nextIcons);

  if (png180) {
    replaceAppleTouchIcon({ rel: 'apple-touch-icon', href: png180, sizes: '180x180' });
  }

  // 3. Attach dynamic Blob manifest with absolute URLs & tinted PNG icons
  if (png192 && png512 && pngMaskable512) {
    const staticManifest = await loadStaticManifest();
    if (!staticManifest || seq !== applySequence) return;

    const origin = window.location.origin;
    const toAbsUrl = (raw: unknown, fallbackPath: string): string => {
      const value = typeof raw === 'string' && raw.length > 0 ? raw : fallbackPath;
      try {
        return new URL(value, origin).href;
      } catch {
        return `${origin}${fallbackPath}`;
      }
    };

    const base = resolveBaseUrl();
    const dynamicManifest = {
      ...staticManifest,
      id: toAbsUrl(staticManifest.id, base),
      start_url: toAbsUrl(staticManifest.start_url, base),
      scope: toAbsUrl(staticManifest.scope, base),
      icons: [
        { src: png192, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: png512, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: pngMaskable512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };

    const blob = new Blob([JSON.stringify(dynamicManifest)], {
      type: 'application/manifest+json',
    });
    const nextBlobUrl = URL.createObjectURL(blob);
    revokeDynamicManifestUrl();
    activeManifestBlobUrl = nextBlobUrl;

    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.href = nextBlobUrl;
    }
  }
}
