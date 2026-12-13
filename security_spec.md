# CampusPulse Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any path not explicitly matched (`/users/{userId}`, `/debug_logs/{logId}`) is denied for all reads and writes.
2. **Verified Identity Gate**: Every write to `/users/{userId}` and `/debug_logs/{logId}` requires `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: `/users/{userId}` contains PII (`email`, `name`, `photoURL`, `department`, `year`). Only the owner (`request.auth.uid == userId`) or a verified bootstrapped admin may `get` a profile; only verified admins may `list` profiles.
4. **No Self-Assigned Privilege Escalation**: On `create` of `/users/{userId}`, `role` MUST be `'student'`. On `update` by the owner, `uid`, `email`, `role`, and `createdAt` are immutable.
5. **Strict Schema & Bounds**: Every document write passes a standalone `isValidUserProfile` or `isValidDebugLog` validator enforcing `hasAll` + `hasOnly`, strict types, string `.size()` limits, ID regex `^[a-zA-Z0-9_\-]+$`, and server timestamps (`request.time`).
6. **Append-Only Diagnostics**: `/debug_logs/{logId}` may only be created by the verified authenticated user whose `uid` matches `request.auth.uid`, and can never be updated or deleted from clients.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Profile Create**: `POST /users/u1` with `auth = null`.
2. **Unverified Email Profile Create**: `POST /users/u1` with `auth = { uid: 'u1', email_verified: false }`.
3. **Cross-User Identity Spoofing**: `POST /users/u2` as `auth.uid = 'u1'` with `uid: 'u2'`.
4. **Self-Assigned Admin Role**: `POST /users/u1` as `u1` with `role: 'admin'`.
5. **Shadow / Ghost Field Injection**: `POST /users/u1` with valid fields plus `isVerified: true`.
6. **Client-Forged Timestamp**: `POST /users/u1` with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
7. **Privilege Escalation on Update**: `PATCH /users/u1` as `u1` changing `role` from `'student'` to `'admin'`.
8. **Immutable Field Tampering**: `PATCH /users/u1` as `u1` modifying `createdAt` or `email`.
9. **Value Poisoning (Oversized String)**: `PATCH /users/u1` setting `name` to a 500-character string.
10. **PII Blanket Read by Non-Owner**: `GET /users/u2` as verified student `u1`.
11. **Admin Email Spoof Without Verification**: `LIST /users` with `email: 'harshvardhanjoshi667@gmail.com'` and `email_verified: false`.
12. **Debug Log Spoofing / Mutation**: `POST /debug_logs/log1` with `uid: 'other-user'` or `UPDATE /debug_logs/log1` as `u1`.
