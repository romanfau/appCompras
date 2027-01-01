import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACCENT_PRESET_LIST,
  ACCENT_THEMES,
  findAccentPresetByHex,
  getAccentToneVariants,
  getDefaultAccentPreset,
  isValidAccentPreset,
  type AccentShade,
} from '../src/core/theme/accentThemes';
import { recolorIconSvg } from '../src/core/theme/dynamicAppIcon';
import { LOCATION_COLORS, pickNextLocationColor } from '../src/features/shopping/types/shopping';

const ROOT = path.resolve(import.meta.dirname, '..');

function readJson<T>(relPath: string): T {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8')) as T;
}

function listFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

test('app.identity.json satisfies PWA manifest constraints and distinct dev/prod DB IDs', () => {
  const identity = readJson<{
    appName: string;
    devAppName: string;
    shortName: string;
    devShortName: string;
    storagePrefix: string;
    collectionPrefix: string;
    authorizedEmails: string[];
    firebase: {
      managedProjectId: string;
      prodDatabaseId: string;
      devDatabaseId: string;
    };
  }>('app.identity.json');

  assert.ok(identity.shortName.length > 0 && identity.shortName.length <= 12, 'shortName must be <= 12 chars');
  assert.ok(identity.devShortName.length > 0 && identity.devShortName.length <= 12, 'devShortName must be <= 12 chars');
  assert.notEqual(
    identity.firebase.prodDatabaseId,
    identity.firebase.devDatabaseId,
    'Production and development Firestore database IDs must differ'
  );
  assert.ok(identity.storagePrefix.length > 0);
  assert.ok(identity.collectionPrefix.length > 0);
});

test('authorizedEmails in app.identity.json stays synchronized with firestore.rules', () => {
  const identity = readJson<{ authorizedEmails: string[] }>('app.identity.json');
  const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');

  const match = rulesText.match(/function\s+authorizedEmails\(\)\s*\{[\s\S]*?return\s*\[([\s\S]*?)\];/);
  assert.ok(match, 'firestore.rules must define authorizedEmails() helper');

  const rulesEmails = Array.from(match[1].matchAll(/'([^']+)'/g)).map((m) => m[1].toLowerCase());
  const identityEmails = identity.authorizedEmails.map((e) => e.trim().toLowerCase());

  assert.deepEqual(
    [...rulesEmails].sort(),
    [...identityEmails].sort(),
    'authorizedEmails in app.identity.json and firestore.rules must stay strictly synchronized'
  );
});

test('deprecated defaultSort is absent from firebase-blueprint.json and isValidSettings in firestore.rules', () => {
  const blueprint = readJson<{
    entities: { UserSettings: { required: string[]; properties: Record<string, unknown> } };
  }>('firebase-blueprint.json');
  assert.ok(!blueprint.entities.UserSettings.required.includes('defaultSort'));
  assert.ok(!('defaultSort' in blueprint.entities.UserSettings.properties));

  const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  const fnMatch = rulesText.match(/function\s+isValidSettings\([\s\S]*?\n\s*\}/);
  assert.ok(fnMatch, 'isValidSettings helper must exist in firestore.rules');
  assert.ok(
    !fnMatch[0].includes('defaultSort'),
    'isValidSettings must not allow or require deprecated defaultSort'
  );
});

test('firebase-applet-config.json defaults safely to the development database', () => {
  const identity = readJson<{ firebase: { devDatabaseId: string; prodDatabaseId: string } }>(
    'app.identity.json'
  );
  const appletConfig = readJson<{ firestoreDatabaseId: string }>('firebase-applet-config.json');

  assert.equal(
    appletConfig.firestoreDatabaseId,
    identity.firebase.devDatabaseId,
    'Committed firebase-applet-config.json must target the development database, never production'
  );
  assert.notEqual(appletConfig.firestoreDatabaseId, identity.firebase.prodDatabaseId);
});

test('src/core/ has zero imports from src/features/ (strict template layering)', () => {
  const coreFiles = listFilesRecursive(path.join(ROOT, 'src/core'));
  assert.ok(coreFiles.length > 0, 'src/core should contain core template modules');

  const violations: string[] = [];
  for (const file of coreFiles) {
    const content = fs.readFileSync(file, 'utf8');
    if (/from\s+['"][^'"]*features\//.test(content)) {
      violations.push(path.relative(ROOT, file));
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Files under src/core/ must not import from src/features/: ${violations.join(', ')}`
  );
});

test('app.identity.json accentPreset is valid and all accent theme palettes define complete hex scales', () => {
  const identity = readJson<{ theme: { accentPreset: string } }>('app.identity.json');

  assert.ok(
    isValidAccentPreset(identity.theme.accentPreset),
    `theme.accentPreset "${identity.theme.accentPreset}" must exist in ACCENT_THEMES`
  );
  assert.equal(getDefaultAccentPreset(), identity.theme.accentPreset);

  const requiredShades: AccentShade[] = [
    '50',
    '100',
    '200',
    '300',
    '400',
    '500',
    '600',
    '700',
    '800',
    '900',
    '950',
  ];
  const hexPattern = /^#[0-9a-f]{6}$/i;

  for (const [key, theme] of Object.entries(ACCENT_THEMES)) {
    assert.equal(theme.id, key);
    assert.ok(theme.label.trim().length > 0, `Preset ${key} must have a non-empty label`);
    assert.match(theme.swatch, hexPattern, `Preset ${key} swatch must be a 6-digit hex color`);
    for (const shade of requiredShades) {
      assert.match(
        theme.shades[shade],
        hexPattern,
        `Preset ${key} shade ${shade} must be a 6-digit hex color`
      );
    }
  }
});

test('firebase.json disables caching on root "/", index.html, sw.js, and version.json', () => {
  const firebaseJson = readJson<{
    hosting: {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
  }>('firebase.json');

  const noCacheSources = firebaseJson.hosting.headers
    .filter((entry) =>
      entry.headers.some(
        (h) => h.key.toLowerCase() === 'cache-control' && h.value.includes('no-store')
      )
    )
    .map((entry) => entry.source);

  assert.ok(
    noCacheSources.includes('/'),
    'firebase.json must explicitly set no-store Cache-Control on "/" so Firebase Hosting CDN does not cache the root HTML'
  );
  assert.ok(
    noCacheSources.some(
      (src) =>
        src.includes('index.html') && src.includes('sw.js') && src.includes('version.json')
    ),
    'firebase.json must disable caching on index.html, sw.js, and version.json'
  );
});

test('PWA manifest.name stays stable without version numbers to preserve desktop shortcut names and icons', () => {
  const viteConfigText = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  const manifestMatch = viteConfigText.match(/manifest:\s*\{[\s\S]*?icons:/);
  assert.ok(manifestMatch, 'vite.config.ts must define VitePWA manifest block');
  assert.ok(
    !manifestMatch[0].includes('appVersion'),
    'PWA manifest.name/short_name must never include appVersion so OS shortcuts and icons stay intact across updates'
  );
});

test('metadata.json and index.html stay synchronized with app.identity.json', () => {
  const identity = readJson<{ appName: string; titleSubtitle: string; description: string }>(
    'app.identity.json'
  );
  const metadata = readJson<{ name: string; description: string }>('metadata.json');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const expectedTitle = `${identity.appName} — ${identity.titleSubtitle}`;

  assert.equal(metadata.name, identity.appName);
  assert.equal(metadata.description, identity.description);
  assert.ok(
    html.includes(`<title>${expectedTitle}</title>`),
    `index.html <title> must match "${expectedTitle}"`
  );
  assert.ok(
    html.includes(`<meta property="og:title" content="${expectedTitle}" />`),
    `index.html og:title must match "${expectedTitle}"`
  );
});

test('src/core/ contains zero hardcoded app-specific identifiers or domain wording', () => {
  const coreFiles = listFilesRecursive(path.join(ROOT, 'src/core'));
  const forbiddenPattern = /appCompras|dbcompras|romanfau|nodal-world|appDespensa|tus listas|listas? de (la )?compra/i;
  const violations: string[] = [];

  for (const file of coreFiles) {
    const content = fs.readFileSync(file, 'utf8');
    if (forbiddenPattern.test(content)) {
      violations.push(path.relative(ROOT, file));
    }
  }

  assert.deepEqual(
    violations,
    [],
    `src/core/ must remain 100% domain- and app-agnostic: ${violations.join(', ')}`
  );
});

test('package.json, vite.config.ts, and appConfig.ts fallback versions stay synchronized', () => {
  const pkg = readJson<{ version: string }>('package.json');
  const viteConfigText = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  const appConfigText = fs.readFileSync(path.join(ROOT, 'src/core/config/appConfig.ts'), 'utf8');

  assert.ok(
    viteConfigText.includes(`'${pkg.version}'`),
    `vite.config.ts fallback version must match package.json (${pkg.version})`
  );
  assert.ok(
    appConfigText.includes(`'${pkg.version}'`),
    `src/core/config/appConfig.ts fallback version must match package.json (${pkg.version})`
  );
});

test('public/ contains no orphaned AI Studio scratch images that bloat PWA precache', () => {
  const aistudioAssetsDir = path.join(ROOT, 'public/assets/aistudio');
  assert.ok(
    !fs.existsSync(aistudioAssetsDir),
    'public/assets/aistudio/ must not exist so unused images are not precached by Workbox'
  );
});

test('accent presets and location colors share the exact 8 high-contrast colors (with black instead of slate) and tone fallback > 8', () => {
  const expectedOrder = ['emerald', 'blue', 'amber', 'violet', 'teal', 'rose', 'indigo', 'black'];
  assert.deepEqual(
    ACCENT_PRESET_LIST.map((p) => p.id),
    expectedOrder,
    'ACCENT_PRESET_LIST must contain the 8 unified presets in high-contrast order ending in black'
  );
  assert.equal(isValidAccentPreset('slate'), false, 'Legacy slate preset must be replaced by black');
  assert.equal(isValidAccentPreset('black'), true, 'Monochrome black preset must be valid');

  assert.equal(LOCATION_COLORS.length, ACCENT_PRESET_LIST.length);
  for (let i = 0; i < ACCENT_PRESET_LIST.length; i += 1) {
    assert.equal(LOCATION_COLORS[i].id, ACCENT_PRESET_LIST[i].id);
    assert.equal(LOCATION_COLORS[i].hex.toLowerCase(), ACCENT_PRESET_LIST[i].swatch.toLowerCase());
    assert.equal(LOCATION_COLORS[i].label, ACCENT_PRESET_LIST[i].label);

    const tones = getAccentToneVariants(ACCENT_PRESET_LIST[i].id);
    assert.equal(tones.length, 3, `Preset ${ACCENT_PRESET_LIST[i].id} must expose 3 tone variants`);
    assert.equal(
      new Set(tones.map((t) => t.hex.toLowerCase())).size,
      3,
      `Preset ${ACCENT_PRESET_LIST[i].id} tone variants must be distinct`
    );
    for (const tone of tones) {
      assert.equal(findAccentPresetByHex(tone.hex), ACCENT_PRESET_LIST[i].id);
    }
  }

  // First 8 locations receive distinct base colors in order
  const assigned: string[] = [];
  for (let i = 0; i < LOCATION_COLORS.length; i += 1) {
    const next = pickNextLocationColor(assigned);
    assert.equal(next.toLowerCase(), LOCATION_COLORS[i].hex.toLowerCase());
    assigned.push(next);
  }

  // 9th location automatically receives a distinct tone variant not in the 8 base colors
  const ninth = pickNextLocationColor(assigned);
  assert.ok(
    !assigned.map((c) => c.toLowerCase()).includes(ninth.toLowerCase()),
    '9th location color must be a distinct tone variant'
  );
  assert.ok(findAccentPresetByHex(ninth) !== null, '9th location tone must belong to a valid accent family');
});

test('public/icon.svg recolors cleanly for any accent preset and adds explicit dimensions for canvas rasterization', () => {
  const baseSvg = fs.readFileSync(path.join(ROOT, 'public/icon.svg'), 'utf8');
  const tintedBlue = recolorIconSvg(baseSvg, ACCENT_THEMES.blue.swatch);

  assert.ok(tintedBlue.includes('width="512" height="512"'), 'Tinted SVG must declare explicit dimensions');
  assert.ok(tintedBlue.includes(ACCENT_THEMES.blue.swatch), 'Tinted SVG must contain target accent hex');
  assert.ok(
    !tintedBlue.toLowerCase().includes('#059669') && !tintedBlue.toLowerCase().includes('#15803d'),
    'Tinted SVG must replace all base brand hex occurrences'
  );
});

test('synced UserSettings preference fields are standard required fields in blueprint and rules and match ACCENT_PRESET_LIST', () => {
  const blueprint = readJson<{
    entities: {
      UserSettings: {
        required: string[];
        properties: Record<string, { enum?: string[] }>;
      };
    };
  }>('firebase-blueprint.json');
  const userSettings = blueprint.entities.UserSettings;
  const standardSyncedFields = ['accentPreset', 'sortPrefs', 'lastAddListIds', 'lastView'];

  for (const field of standardSyncedFields) {
    assert.ok(
      field in userSettings.properties,
      `UserSettings in firebase-blueprint.json must declare field "${field}"`
    );
    assert.ok(
      userSettings.required.includes(field),
      `UserSettings field "${field}" must be a standard required field in firebase-blueprint.json`
    );
  }

  assert.deepEqual(
    userSettings.properties.accentPreset.enum,
    ACCENT_PRESET_LIST.map((p) => p.id),
    'UserSettings.accentPreset enum in firebase-blueprint.json must match ACCENT_PRESET_LIST'
  );

  const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  const accentFnMatch = rulesText.match(/function\s+isValidAccentPreset\([\s\S]*?\n\s*\}/);
  assert.ok(accentFnMatch, 'firestore.rules must define isValidAccentPreset()');
  for (const preset of ACCENT_PRESET_LIST) {
    assert.ok(
      accentFnMatch[0].includes(`'${preset.id}'`),
      `firestore.rules isValidAccentPreset() must allow preset "${preset.id}"`
    );
  }
});

test('AddProductSheet saves lastAddListIds only on Añadir actions, never on location chip toggles', () => {
  const sheetText = fs.readFileSync(
    path.join(ROOT, 'src/features/shopping/components/AddProductSheet.tsx'),
    'utf8'
  );
  const toggleFnMatch = sheetText.match(/const\s+toggleLocationChip\s*=[\s\S]*?\n\s*\};/);
  assert.ok(toggleFnMatch, 'AddProductSheet must define toggleLocationChip');
  assert.ok(
    !toggleFnMatch[0].includes('saveLastAddListIds') && !toggleFnMatch[0].includes('saveAddListIds'),
    'toggleLocationChip must not persist lastAddListIds; persistence must happen only when pressing Añadir'
  );
  assert.ok(
    sheetText.includes('saveLastAddListIds('),
    'AddProductSheet must persist lastAddListIds when submitting or quick-adding'
  );
});

test('AddProductSheet and EditEntryModal omit redundant Cancelar button while keeping X close button and Escape handling', () => {
  for (const relPath of [
    'src/features/shopping/components/AddProductSheet.tsx',
    'src/features/shopping/components/EditEntryModal.tsx',
  ]) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(
      !content.includes('Cancelar'),
      `${relPath} must not render a redundant Cancelar button`
    );
    assert.ok(
      content.includes('useEscapeKey('),
      `${relPath} must retain Escape key close behavior`
    );
    assert.ok(
      content.includes('aria-label="Cerrar"'),
      `${relPath} must retain the header X close button`
    );
  }
});

test('firebase.json sets defensive HTTP security headers while allowing Google Sign-In popups', () => {
  const firebaseJson = readJson<{
    hosting: {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
  }>('firebase.json');

  const globalRule = firebaseJson.hosting.headers.find((h) => h.source === '**');
  assert.ok(globalRule, 'firebase.json must define a global "**" headers rule');

  const headerMap = new Map(
    globalRule.headers.map((h) => [h.key.toLowerCase(), h.value])
  );
  assert.equal(headerMap.get('x-content-type-options'), 'nosniff');
  assert.equal(headerMap.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(headerMap.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.ok(headerMap.get('permissions-policy')?.includes('camera=()'));
  assert.equal(
    headerMap.get('cross-origin-opener-policy'),
    'same-origin-allow-popups',
    'COOP must allow popups so Firebase Google signInWithPopup works'
  );
});

test('vite.config.ts avoids deprecated __dirname and configures vendor code splitting', () => {
  const viteConfigText = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  assert.ok(
    !viteConfigText.includes('__dirname'),
    'vite.config.ts should use import.meta.dirname instead of deprecated __dirname'
  );
  assert.ok(
    viteConfigText.includes('import.meta.dirname'),
    'vite.config.ts must resolve paths using import.meta.dirname'
  );
  assert.ok(
    viteConfigText.includes('codeSplitting') && viteConfigText.includes('vendor-firebase'),
    'vite.config.ts must split heavy vendor chunks (vendor-firebase, vendor-react)'
  );
});

test('SHOPPING_COLLECTIONS displayed in SettingsView matches all Firestore collections in firebase-blueprint.json and firestore.rules', () => {
  const identity = readJson<{ collectionPrefix: string }>('app.identity.json');
  const blueprint = readJson<{ firestore: Record<string, unknown> }>('firebase-blueprint.json');
  const collectionsText = fs.readFileSync(
    path.join(ROOT, 'src/features/shopping/config/collections.ts'),
    'utf8'
  );
  const settingsViewText = fs.readFileSync(
    path.join(ROOT, 'src/features/shopping/components/SettingsView.tsx'),
    'utf8'
  );
  const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');

  const codeCollections = Array.from(
    collectionsText.matchAll(/collectionName\(\s*'([^']+)'\s*\)/g)
  )
    .map((m) => `${identity.collectionPrefix}${m[1]}`)
    .sort();

  const blueprintCollections = Object.keys(blueprint.firestore)
    .map((p) => p.replace(/^\//, '').split('/')[0])
    .sort();

  const rulesCollections = Array.from(
    rulesText.matchAll(/match\s+\/([a-zA-Z0-9_]+)\/\{[a-zA-Z0-9_]+\}/g)
  )
    .map((m) => m[1])
    .filter((name) => name !== 'databases')
    .sort();

  assert.deepEqual(
    codeCollections,
    blueprintCollections,
    'SHOPPING_COLLECTIONS must match all collections declared in firebase-blueprint.json'
  );
  assert.deepEqual(
    codeCollections,
    rulesCollections,
    'SHOPPING_COLLECTIONS must match all collections declared in firestore.rules'
  );
  assert.ok(
    codeCollections.includes(`${identity.collectionPrefix}config`),
    'SHOPPING_COLLECTIONS must include the active config collection'
  );
  assert.ok(
    !codeCollections.includes(`${identity.collectionPrefix}settings`),
    'Legacy settings collection must not exist in SHOPPING_COLLECTIONS'
  );
  assert.ok(
    settingsViewText.includes('Object.values(SHOPPING_COLLECTIONS)'),
    'SettingsView must display the complete list from Object.values(SHOPPING_COLLECTIONS)'
  );
});

test('AddProductSheet and EditEntryModal both share LocationChipsSelector with occupied-location guards', () => {
  for (const relPath of [
    'src/features/shopping/components/AddProductSheet.tsx',
    'src/features/shopping/components/EditEntryModal.tsx',
  ]) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(
      content.includes('<LocationChipsSelector'),
      `${relPath} must use the shared multi-select LocationChipsSelector component`
    );
    assert.ok(
      content.includes('occupiedListIds=') && content.includes('onOccupiedClick='),
      `${relPath} must dim and guard already-occupied locations via occupiedListIds and onOccupiedClick`
    );
  }
});

test('Settings location and catalog managers use inline delete confirmations instead of modal ConfirmDialog', () => {
  for (const relPath of [
    'src/features/shopping/components/settings/LocationsManagerSection.tsx',
    'src/features/shopping/components/settings/CatalogManagerSection.tsx',
  ]) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(
      !content.includes('ConfirmDialog'),
      `${relPath} must confirm deletions inline rather than opening modal ConfirmDialog`
    );
    assert.ok(
      content.includes('confirmDeleteId'),
      `${relPath} must manage inline delete confirmation state`
    );
  }
});

test('PWA install button is removed from Settings and header while keeping the iOS/Android text guide', () => {
  const installBtnPath = path.join(ROOT, 'src/core/components/PWAInstallButton.tsx');
  assert.ok(
    !fs.existsSync(installBtnPath),
    'Unused PWAInstallButton.tsx component must be removed'
  );

  const subcardText = fs.readFileSync(
    path.join(ROOT, 'src/core/components/settings/AppearanceAndInstallSubcard.tsx'),
    'utf8'
  );
  assert.ok(!subcardText.includes('PWAInstallButton'));
  assert.ok(subcardText.includes('Añadir a pantalla de inicio'));

  const coreLayoutText = fs.readFileSync(
    path.join(ROOT, 'src/core/components/CoreLayout.tsx'),
    'utf8'
  );
  assert.ok(!coreLayoutText.includes('PWAInstallButton'));
});

test('LWW offline queue and cross-tab storage synchronization are wired in core and shopping layers', () => {
  const accentText = fs.readFileSync(path.join(ROOT, 'src/core/theme/accentThemes.ts'), 'utf8');
  assert.ok(
    accentText.includes('subscribeCrossTabStorage'),
    'accentThemes.ts must synchronize accent changes across open browser tabs via storage events'
  );

  const prefsText = fs.readFileSync(
    path.join(ROOT, 'src/features/shopping/hooks/useSyncedPreferences.ts'),
    'utf8'
  );
  assert.ok(
    prefsText.includes('subscribeCrossTabStorage'),
    'useSyncedPreferences.ts must synchronize mirrored preferences across tabs via storage events'
  );

  const storeText = fs.readFileSync(
    path.join(ROOT, 'src/features/shopping/store/useShoppingStore.tsx'),
    'utf8'
  );
  assert.ok(
    storeText.includes('flushShoppingOfflineQueue') &&
      storeText.includes('applyOfflineMutationsToState') &&
      storeText.includes('subscribeCrossTabStorage'),
    'useShoppingStore.tsx must wire LWW offline queue replay, optimistic projection, and cross-tab storage sync'
  );
});


