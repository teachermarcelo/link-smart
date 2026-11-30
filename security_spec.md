# LINK SMART — Firestore Security Specification (Phase 0)

## 1. Data Invariants

1. **Identity Isolation (PII Protection)**: Every document in `users/{userId}` is strictly private to `request.auth.uid == userId` or verified admin (`marcellospropaganda@gmail.com`). No user can read, list, or modify another user's profile.
2. **No Self-Assigned Admin Privileges**: Users registering in `users/{userId}` can only set `role: "user"` (unless already verified as bootstrapped admin) and can never mutate `role` during profile updates.
3. **Strict Resource Ownership**: Every document in `links`, `categories`, `clicks`, `webhooks`, and `audit_logs` has an immutable `ownerId` matching `request.auth.uid`. List queries enforce `resource.data.ownerId == request.auth.uid || isAdmin()` on the server rule itself.
4. **Global Slug Uniqueness & Anti-Hijacking**: `public_links/{slug}` enforces single-document `get` only (`allow list: if false` prevents scraping). Creating a slug fails if the slug document already exists, and updating/deleting a slug requires `existing().ownerId == request.auth.uid || isAdmin()`.
5. **URL Scheme Safety**: `originalUrl` in `links` and `public_links`, and `url` in `webhooks`, MUST match `^https?://.+`, strictly blocking `javascript:`, `data:`, `vbscript:`, and `file:` schemes at the database layer.
6. **Temporal Integrity & Immutability**: `createdAt` and `updatedAt` are validated against `request.time`. `createdAt`, `ownerId`, and `uid` are immutable on update.
7. **Volumetric Limits & Shadow Field Blocking**: Every string field enforces `.size()` limits matching `firebase-blueprint.json`, every array (`webhooks.events`) enforces `.size() >= 1 && .size() <= 10` plus element type validation, and every create/update uses strict `hasAll` + `hasOnly` / `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Self-Assigned Admin Role on User Create**: `users/attacker` with `{ role: "admin", ... }` by non-admin.
2. **PII Cross-User Read**: `get users/victimUid` by `attackerUid`.
3. **Role Escalation Update**: `update users/attacker` modifying `role` to `"admin"`.
4. **Shadow Field Injection on Link Create**: `links/l1` including extra undeclared key `isPromoted: true`.
5. **Identity Spoofing on Link Create**: `links/l2` with `ownerId: "victimUid"` by `attackerUid`.
6. **Dangerous URL Scheme (`javascript:`)**: `links/l3` with `originalUrl: "javascript:alert(1)"`.
7. **Slug Hijacking on `public_links`**: `update public_links/oferta-anny` owned by `victimUid` from `attackerUid`.
8. **Slug Enumeration (`list` on `public_links`)**: `list public_links` by any client.
9. **Immutable Field Tampering**: `update links/l1` modifying `ownerId` or `createdAt`.
10. **Forged Client Timestamp**: `create links/l4` with `createdAt` set to a past client timestamp instead of `request.time`.
11. **Oversized ID Poisoning**: `create links/<200-char-invalid-id>` violating `isValidId()`.
12. **Unbounded Webhook Events Array**: `create webhooks/w1` with `events` containing 15 elements or non-string entry `[123]`.
