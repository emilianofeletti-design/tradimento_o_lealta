# Security Specification — Tradimento o Lealtà Cloud Multiplayer

## 1. Data Invariants
1. **No Unauthenticated / Unverified Writes or Reads**: All access to `/rooms/{roomCode}` and `/rooms/{roomCode}/members/{memberUid}` requires `request.auth != null && request.auth.token.email_verified == true`.
2. **No Room Scraping**: `allow list: if false;` on both `/rooms` and `/rooms/{roomCode}/members`. Clients can only access a room by knowing its exact 6-character code (`^[A-Z0-9]{6}$`).
3. **In-Progress Room Isolation**: Once a room transitions from `OPEN` (`LOBBY`) to `IN_PROGRESS` or `CLOSED`, only active members listed in `resource.data.memberUids` can read `/rooms/{roomCode}`.
4. **Master Gate Subcollection Access**: Access to `/rooms/{roomCode}/members/{memberUid}` requires verifying parent room membership via `get(/databases/$(database)/documents/rooms/$(roomCode))`.
5. **Atomicity Guarantee**: Creating or joining a room must atomically write both `/rooms/{roomCode}` and `/rooms/{roomCode}/members/{uid}` (`existsAfter`). Leaving a room must atomically update `/rooms/{roomCode}/members/{uid}.status == 'LEFT'` (`getAfter`).
6. **Immutable Fields**: `roomCode`, `originalHostUid`, and `createdAt` on `/rooms/{roomCode}` (and `uid`, `roomCode`, `joinedAt` on `/members/{memberUid}`) can never be altered after creation.
7. **Strict Server Timestamps**: `createdAt` / `joinedAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on create and update.
8. **Terminal State Locking**: Once `rooms/{roomCode}.status == 'CLOSED'`, all subsequent updates are denied.
9. **Monotonic Versioning**: Every update to `/rooms/{roomCode}` must increment `stateVersion` by exactly `1` and set `lastActorUid == request.auth.uid`.
10. **Bounded Arrays & Strict Keys**: `memberUids` is bounded to `1..12` elements; shadow fields are rejected via `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Attack Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Create**: Create `/rooms/ABC123` with `auth: null`.
2. **Unverified Email Spoof**: Create `/rooms/ABC123` with `auth: { uid: 'u1', token: { email_verified: false } }`.
3. **ID Poisoning**: Create `/rooms/invalid-long-id-with-symbols!!!` (fails `^[A-Z0-9]{6}$`).
4. **Identity Spoofing on Create**: User `u1` creates `/rooms/ABC123` with `originalHostUid: 'u2'` or `lastActorUid: 'u2'`.
5. **Shadow / Ghost Field Injection**: Create `/rooms/ABC123` containing an extra field `isAdmin: true`.
6. **Orphaned Room Create (Atomicity Bypass)**: Create `/rooms/ABC123` without atomically creating `/rooms/ABC123/members/u1`.
7. **Client Timestamp Forgery**: Create `/rooms/ABC123` with a forged `createdAt` or `updatedAt` timestamp != `request.time`.
8. **Room Enumeration / Scraping**: Perform `list` query on `/rooms`.
9. **Non-Member Read of In-Progress Room**: User `u3` (not in `memberUids`) attempts `get` on `/rooms/ABC123` when `status == 'IN_PROGRESS'`.
10. **Privilege Escalation (Non-Host Update of Host Field)**: Member `u2` attempts to update `hostUid` to `'u2'` while host `u1` is still in the room.
11. **Value Poisoning on Allowed Key**: Member `u1` attempts to update `phase` to `'HACKED_PHASE'` or `stateVersion` to `'string'`.
12. **Terminal State Resurrection**: Host `u1` attempts to update `/rooms/ABC123` after `status == 'CLOSED'`.
