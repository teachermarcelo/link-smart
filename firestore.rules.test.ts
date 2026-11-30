import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

const rules = fs.readFileSync(rulesPath, 'utf-8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));

test('Firestore Rules: Global default-deny safety net is present first', () => {
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('Firestore Rules: Every blueprint collection has a dedicated match block', () => {
  const paths = Object.keys(blueprint.firestore);
  for (const collectionPath of paths) {
    const cleanPath = collectionPath.replace(/^\//, '');
    assert.ok(
      rules.includes(`match /${cleanPath}`),
      `Missing match block for blueprint path ${collectionPath}`
    );
  }
});

test('Firestore Rules: Dirty Dozen invariants are enforced structurally', () => {
  // 1 & 3: No self-assigned admin role on create or update
  assert.match(rules, /\(incoming\(\)\.role == 'user' \|\| isAdmin\(\)\)/);
  assert.match(rules, /incoming\(\)\.role == existing\(\)\.role/);

  // 2: PII isolation on users
  assert.match(rules, /match \/users\/\{userId\}[\s\S]*allow get: if isValidId\(userId\) && \(isOwner\(userId\) \|\| isAdmin\(\)\)/);

  // 4: Shadow field protection via hasAll + hasOnly
  assert.match(rules, /function isValidShortLink[\s\S]*data\.keys\(\)\.hasAll[\s\S]*data\.keys\(\)\.hasOnly/);

  // 5: Identity binding on create
  assert.match(rules, /incoming\(\)\.ownerId == request\.auth\.uid/);

  // 6: Dangerous URL schemes blocked by regex
  assert.match(rules, /url\.matches\('\^https\?:\/\/\.\+'\)/);

  // 7 & 8: Public slug single-get only, list forbidden
  assert.match(rules, /match \/public_links\/\{slug\}[\s\S]*allow get: if isValidSlug\(slug\);[\s\S]*allow list: if false;/);

  // 9 & 10: Immutability and server timestamp verification
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);

  // 11: ID poisoning guard
  assert.match(rules, /function isValidId\(id\)/);

  // 12: Bounded webhook events list with allowlist
  assert.match(rules, /data\.events\.size\(\) >= 1 && data\.events\.size\(\) <= 10/);
  assert.match(rules, /data\.events\.hasOnly\(\['link\.created', 'link\.updated', 'link\.deleted', 'link\.clicked'\]\)/);

  // Verified user enforcement
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
});
