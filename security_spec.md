# appCompras Security Specification (Phase 0: Payload-First Security TDD)

## 1. Data Invariants
1. **Namespace Isolation**: All appCompras collections are strictly prefixed (`appCompras_lists`, `appCompras_products`, `appCompras_entries`, `appCompras_config`) so they never collide with other apps sharing the same Firebase project. A default-deny rule blocks all unmatched paths, and legacy `appCompras_settings/{userId}` allows owner-only `get` and `delete` exclusively for one-time migration cleanup.
2. **Allowlisted Verified User Identity**: Every read and write requires `request.auth != null && request.auth.token.email_verified == true && request.auth.token.email.lower() in authorizedEmails()`. Currently `authorizedEmails()` contains only `['romanfau@gmail.com']`; additional accounts can be added simultaneously in `app.identity.json` and `firestore.rules`. Owner documents additionally enforce `ownerId == request.auth.uid` (and `userId == request.auth.uid` for config) so each authorized user's data remains strictly isolated.
3. **Referential Integrity ("Todo" Rule)**: An active `ListEntry` in `appCompras_entries` CANNOT exist unless both its `listId` exists in `appCompras_lists` (owned by `request.auth.uid`) AND its `productId` exists in `appCompras_products` (owned by `request.auth.uid`) post-batch (`existsAfter`/`getAfter`). No item can belong only to "Todo".
4. **Immutable Core Fields**: `id`, `ownerId`, `createdAt`, and (on entries) `listId` and `productId` are immutable after creation.
5. **Temporal Integrity**: `createdAt == request.time` on creation; `updatedAt == request.time` on creation and update.
6. **Strict Schema & Bounds**: No shadow/ghost keys allowed (`hasOnly`). Every string is strictly bounded (`maxLength`), hex colors match `^#[0-9a-fA-F]{6}$`, IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars), and `UserSettings` (`appCompras_config`) contains only `ownerId`, `seededDefaults`, `accentPreset`, `sortPrefs`, `lastAddListIds`, `lastView`, `createdAt`, and `updatedAt` (deprecated `defaultSort` is rejected on writes).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Identity Spoofing on List Creation**:
   `{ id: "lst_1", ownerId: "victim_uid", name: "SanAgus", color: "#059669", order: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`
2. **Unverified Email Bypass**:
   Valid payload sent with `auth.token.email_verified = false`.
3. **Shadow / Ghost Field Injection on Product**:
   `{ id: "prd_1", ownerId: "attacker_uid", name: "Leche", normalizedName: "leche", isFavorite: false, lastCheckedAt: null, isAdmin: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`
4. **Orphaned ListEntry (Non-Existent List / "Todo"-Only Hack)**:
   `{ id: "todo__prd_1", ownerId: "attacker_uid", listId: "todo_fake", productId: "prd_1", quantity: "1", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`
5. **Cross-Owner Entry Attachment**:
   `{ id: "victim_list__prd_1", ownerId: "attacker_uid", listId: "victim_list", productId: "prd_1", quantity: "2", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`
6. **Resource Exhaustion / Oversized Product Name**:
   `{ id: "prd_big", ownerId: "attacker_uid", name: "A".repeat(101), normalizedName: "a".repeat(101), isFavorite: false, lastCheckedAt: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`
7. **ID Poisoning (Invalid Characters / Path Traversal)**:
   Document ID `"../otherApp_users/admin"` or `"a".repeat(200)`.
8. **Invalid Hex Color Injection**:
   `{ id: "lst_bad", ownerId: "attacker_uid", name: "Test", color: "javascript:alert(1)", order: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`
9. **Client Timestamp Forgery**:
   `{ id: "lst_time", ownerId: "attacker_uid", name: "Test", color: "#2563EB", order: 1, createdAt: Timestamp(2099-01-01), updatedAt: Timestamp(2099-01-01) }`
10. **Immutable Field Tampering on Update**:
    Updating `appCompras_products/prd_1` with `{ ownerId: "other_uid", updatedAt: serverTimestamp() }` or modifying `createdAt`.
11. **Value Poisoning on Allowed Update Field**:
    Updating `appCompras_entries/lst_1__prd_1` with `{ quantity: 999999, updatedAt: serverTimestamp() }` (number instead of string) or `quantity: "x".repeat(41)`.
12. **Blanket List Query Scraping**:
    Running `getDocs(collection(db, "appCompras_products"))` without `where("ownerId", "==", request.auth.uid)` when another user's documents exist.
13. **Unauthorized Verified Google Account Access**:
    Valid payload or read request sent by a verified Google account whose `auth.token.email` is not listed in `authorizedEmails()` (e.g. `other.user@gmail.com`).
