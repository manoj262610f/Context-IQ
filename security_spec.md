# Context IQ 2.0 Security Specification (Payload-First Rules TDD)

## 1. Data Invariants
1. **Default Deny**: All unmatched paths deny read and write operations.
2. **Verified Identity**: Write operations require an authenticated account with `email_verified == true`.
3. **No Self-Assigned Privileges**: Users creating `/users/{userId}` can only assign `role: 'viewer'` for their own UID. Admin privileges are granted strictly via trusted server-issued custom claims (`admin: true` / `role: 'admin'`) or an existing admin-managed role document — never via hardcoded email/UID in `firestore.rules`.
4. **PII Isolation**: User emails live exclusively under `/users/{userId}/private/info` and are readable only by the owner or an admin.
5. **Investigation Ownership & Size Bounds**: Every `/investigations/{investigationId}` must set `ownerId == request.auth.uid`, enforce `evidence.size() <= 5`, `documentCount` between `1` and `30`, `tags.size() <= 10`, immutable `ownerId`/`createdAt`, and server timestamp `request.time`.
6. **Master Gate Subcollection Sync**: `/investigations/{investigationId}/documents/{docRecordId}` checks that its parent investigation exists and belongs to `request.auth.uid` (or admin).
7. **Immutable Audit Trail**: `/auditLogs/{logId}` is append-only (`update` and `delete` always denied), binds `actorUid == request.auth.uid`, and is readable strictly by admins.
8. **Admin-Only Configuration & Backups**: `/systemConfig/{configId}` and `/backups/{backupId}` mutations require `isAdmin()`.
9. **Separated Benchmark Records**: `/evaluationRuns/{runId}` is immutable after creation (`update` denied) and strictly distinguishes `'core'`, `'adversarial'`, `'reliability'`, `'integrity'`, and `'independent'`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Be Denied)
1. **Privilege Escalation on Signup**: Non-admin creates `/users/u1` with `{ "role": "admin" }`.
2. **Role Tampering on Update**: Non-admin updates `/users/u1` changing `role` from `"viewer"` to `"admin"`.
3. **Claim / Verification Spoofing**: Unverified token (`email_verified: false`) attempts to create or update `/users/u1` or claim admin privileges.
4. **PII Leak Attempt**: User `u2` reads `/users/u1/private/info`.
5. **Shadow Field Injection**: User creates `/investigations/i1` with extra ghost field `"isVerified": true`.
6. **Identity Spoofing on Investigation**: User `u1` creates `/investigations/i1` with `"ownerId": "u2"`.
7. **Oversized Evidence Array**: User creates `/investigations/i1` with 6 evidence IDs (`["D1","D2","D3","D4","D5","D6"]`).
8. **Client-Spoofed Timestamp**: User creates `/investigations/i1` with hardcoded `createdAt` instead of `request.time`.
9. **Cross-Tenant List Scraping**: Non-admin executes unfiltered `list` on `/investigations`.
10. **Orphaned Document Subrecord**: User writes `/investigations/nonexistent/documents/d1`.
11. **Audit Log Tampering**: Even an admin attempts `update` or `delete` on `/auditLogs/log1`.
12. **Path ID Poisoning**: User writes `/investigations/` with a 200-character or punctuation-filled document ID.
