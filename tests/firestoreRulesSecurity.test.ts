import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8')
) as {
  entities: Record<string, { required: string[]; properties: Record<string, unknown> }>;
  firestore: Record<string, { schema: { $ref: string } }>;
};
const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8')) as {
  firestore: Array<{ database: string; rules: string }>;
};
const identity = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.identity.json'), 'utf8')) as {
  firebase: { prodDatabaseId: string; devDatabaseId: string };
};

function extractBlock(startPattern: RegExp): string {
  const match = rulesText.match(startPattern);
  assert.ok(match && match.index !== undefined, `Expected block matching ${startPattern}`);
  const openBraceIdx = match.index + match[0].length - 1;
  assert.equal(rulesText[openBraceIdx], '{', `Pattern ${startPattern} must end with opening brace`);
  let depth = 0;
  for (let i = openBraceIdx; i < rulesText.length; i += 1) {
    const ch = rulesText[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return rulesText.slice(match.index, i + 1);
      }
    }
  }
  throw new Error(`Unclosed block for ${startPattern}`);
}

function extractStringArray(source: string, method: 'hasAll' | 'hasOnly'): string[] {
  const regex = new RegExp(`data\\.keys\\(\\)\\.${method}\\(\\[([\\s\\S]*?)\\]\\)`);
  const match = source.match(regex);
  assert.ok(match, `Expected data.keys().${method}([...])`);
  return Array.from(match[1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
}

test('firestore.rules enforces default-deny catch-all and verified email allowlist', () => {
  assert.match(
    rulesText,
    /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/,
    'firestore.rules must keep global default-deny catch-all'
  );

  const isVerifiedBlock = extractBlock(/function\s+isVerified\(\)\s*\{/);
  assert.ok(isVerifiedBlock.includes('isSignedIn()'));
  assert.ok(isVerifiedBlock.includes('request.auth.token.email_verified == true'));
  assert.ok(isVerifiedBlock.includes('request.auth.token.email.lower() in authorizedEmails()'));

  // Never allow blanket authenticated reads
  assert.ok(
    !/allow\s+(read|list|get):\s*if\s+(true|isSignedIn\(\)|isVerified\(\))\s*;/.test(rulesText),
    'Rules must never allow un-scoped reads without ownerId / userId isolation'
  );
});

test('every collection in firebase-blueprint.json is matched in firestore.rules with strict owner isolation and immutable fields', () => {
  const collectionMap: Array<{ path: string; entity: string; validator: string }> = [
    { path: '/appCompras_lists/{listId}', entity: 'ShoppingList', validator: 'isValidList' },
    { path: '/appCompras_products/{productId}', entity: 'CatalogProduct', validator: 'isValidProduct' },
    { path: '/appCompras_entries/{entryId}', entity: 'ListEntry', validator: 'isValidEntry' },
    { path: '/appCompras_config/{userId}', entity: 'UserSettings', validator: 'isValidSettings' },
  ];

  assert.deepEqual(
    Object.keys(blueprint.firestore).sort(),
    collectionMap.map((c) => c.path).sort(),
    'Security test collection map must cover every collection in firebase-blueprint.json'
  );

  for (const col of collectionMap) {
    const escapedPath = col.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matchBlock = extractBlock(new RegExp(`match\\s+${escapedPath}\\s*\\{`));

    assert.ok(matchBlock.includes('allow get:'), `${col.path} must define allow get`);
    assert.ok(
      /allow\s+list:\s*if\s+isVerified\(\)\s*&&\s*existing\(\)\.ownerId\s*==\s*request\.auth\.uid;/.test(
        matchBlock
      ),
      `${col.path} allow list must enforce isVerified() && existing().ownerId == request.auth.uid`
    );
    assert.ok(matchBlock.includes(`${col.validator}(incoming()`), `${col.path} must call ${col.validator}`);
    assert.ok(matchBlock.includes('incoming().createdAt == request.time'), `${col.path} create must enforce server createdAt`);
    assert.ok(matchBlock.includes('incoming().updatedAt == request.time'), `${col.path} create/update must enforce server updatedAt`);
    assert.ok(matchBlock.includes('incoming().ownerId == existing().ownerId'), `${col.path} update must keep ownerId immutable`);
    assert.ok(matchBlock.includes('incoming().createdAt == existing().createdAt'), `${col.path} update must keep createdAt immutable`);

    // Validator hasAll & hasOnly keys must match blueprint required fields 1:1
    const validatorBlock = extractBlock(new RegExp(`function\\s+${col.validator}\\([^)]*\\)\\s*\\{`));
    const hasAllKeys = extractStringArray(validatorBlock, 'hasAll');
    const hasOnlyKeys = extractStringArray(validatorBlock, 'hasOnly');
    const blueprintRequired = blueprint.entities[col.entity].required;

    assert.deepEqual(
      [...hasAllKeys].sort(),
      [...blueprintRequired].sort(),
      `${col.validator} hasAll keys must match ${col.entity}.required in firebase-blueprint.json`
    );
    assert.deepEqual(
      [...hasOnlyKeys].sort(),
      [...blueprintRequired].sort(),
      `${col.validator} hasOnly keys must match ${col.entity}.required in firebase-blueprint.json`
    );
  }
});

test('appCompras_entries enforces cross-collection referential integrity and ownership on create', () => {
  const entriesBlock = extractBlock(/match\s+\/appCompras_entries\/\{entryId\}\s*\{/);
  assert.ok(
    entriesBlock.includes(
      'existsAfter(/databases/$(database)/documents/appCompras_lists/$(incoming().listId))'
    ),
    'Entry creation must verify target list existsAfter'
  );
  assert.ok(
    entriesBlock.includes(
      'getAfter(/databases/$(database)/documents/appCompras_lists/$(incoming().listId)).data.ownerId == request.auth.uid'
    ),
    'Entry creation must verify target list belongs to request.auth.uid'
  );
  assert.ok(
    entriesBlock.includes(
      'existsAfter(/databases/$(database)/documents/appCompras_products/$(incoming().productId))'
    ),
    'Entry creation must verify target product existsAfter'
  );
  assert.ok(
    entriesBlock.includes(
      'getAfter(/databases/$(database)/documents/appCompras_products/$(incoming().productId)).data.ownerId == request.auth.uid'
    ),
    'Entry creation must verify target product belongs to request.auth.uid'
  );
  assert.ok(
    entriesBlock.includes("incoming().diff(existing()).affectedKeys().hasOnly(['quantity', 'comment', 'updatedAt'])"),
    'Entry update must allow updating quantity and/or comment only'
  );
  const entryValidator = extractBlock(/function\s+isValidEntry\([^)]*\)\s*\{/);
  assert.ok(
    entryValidator.includes('data.comment is string && data.comment.size() <= 160'),
    'isValidEntry must bound comment string length to 160 chars'
  );
});

test('appCompras_config validates all 4 required preference fields securely and legacy appCompras_settings allows only owner get/delete', () => {
  const sortPrefsBlock = extractBlock(/function\s+isValidSortPrefs\([^)]*\)\s*\{/);
  assert.ok(sortPrefsBlock.includes('prefs.size() <= 50'));
  assert.ok(
    sortPrefsBlock.includes("prefs.values().hasOnly(['updatedAt', 'alpha', 'lastCheckedAt'])"),
    'isValidSortPrefs must prevent value poisoning on dynamic list:<id> keys'
  );

  const lastViewBlock = extractBlock(/function\s+isValidLastView\([^)]*\)\s*\{/);
  assert.ok(lastViewBlock.includes("view.tab in ['todo', 'favorites']"));
  assert.ok(lastViewBlock.includes("view.tab == 'list'"));
  assert.ok(lastViewBlock.includes('isValidId(view.listId)'));
  assert.ok(!lastViewBlock.includes("'settings'"), 'isValidLastView must never allow settings tab');

  const configMatch = extractBlock(/match\s+\/appCompras_config\/\{userId\}\s*\{/);
  // Must allow legacy backfill + defaultSort removal on existing prod/dev documents
  for (const key of [
    'seededDefaults',
    'accentPreset',
    'sortPrefs',
    'lastAddListIds',
    'lastView',
    'defaultSort',
    'updatedAt',
  ]) {
    assert.ok(
      configMatch.includes(`'${key}'`),
      `appCompras_config update migration branch must include '${key}'`
    );
  }

  // Legacy appCompras_settings cleanup path must strictly restrict to owner get + delete only
  const legacySettingsMatch = extractBlock(/match\s+\/appCompras_settings\/\{userId\}\s*\{/);
  assert.ok(
    /allow\s+get:\s*if\s+isVerified\(\)\s*&&\s*isValidId\(userId\)\s*&&\s*userId\s*==\s*request\.auth\.uid;/.test(
      legacySettingsMatch
    ),
    'Legacy appCompras_settings must allow get only for the owning verified user'
  );
  assert.ok(
    /allow\s+delete:\s*if\s+isVerified\(\)\s*&&\s*isValidId\(userId\)\s*&&\s*userId\s*==\s*request\.auth\.uid;/.test(
      legacySettingsMatch
    ),
    'Legacy appCompras_settings must allow delete only for the owning verified user'
  );
  assert.ok(
    !/allow\s+(list|create|update|write|read)\b/.test(legacySettingsMatch),
    'Legacy appCompras_settings must forbid list, create, update, write, and blanket read'
  );
});

test('firebase.json binds the exact same firestore.rules file to BOTH production and development databases', () => {
  const targets = new Map(firebaseJson.firestore.map((entry) => [entry.database, entry.rules]));

  assert.equal(
    targets.get(identity.firebase.prodDatabaseId),
    'firestore.rules',
    `firebase.json must bind firestore.rules to production DB (${identity.firebase.prodDatabaseId})`
  );
  assert.equal(
    targets.get(identity.firebase.devDatabaseId),
    'firestore.rules',
    `firebase.json must bind firestore.rules to development DB (${identity.firebase.devDatabaseId})`
  );
});
