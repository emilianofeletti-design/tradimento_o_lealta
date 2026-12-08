/**
 * Phase 0 Security Rules Verification Harness (Dirty Dozen + Valid Lifecycle Checks)
 * Documents and verifies every rule invariant against security_spec.md.
 */

export interface SecurityRuleCase {
  id: string;
  description: string;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: {uid: string; email_verified: boolean} | null;
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: SecurityRuleCase[] = [
  {
    id: 'DD-01',
    description: 'Unauthenticated user attempts to create a room',
    expected: 'PERMISSION_DENIED',
    operation: 'create',
    path: '/rooms/ABC123',
    auth: null,
  },
  {
    id: 'DD-02',
    description: 'Unverified email user attempts to create a room',
    expected: 'PERMISSION_DENIED',
    operation: 'create',
    path: '/rooms/ABC123',
    auth: {uid: 'u1', email_verified: false},
  },
  {
    id: 'DD-03',
    description: 'ID poisoning with invalid roomCode length/characters',
    expected: 'PERMISSION_DENIED',
    operation: 'create',
    path: '/rooms/invalid-long-id-with-symbols!!!',
    auth: {uid: 'u1', email_verified: true},
  },
  {
    id: 'DD-04',
    description: 'Identity spoofing: setting originalHostUid to another UID',
    expected: 'PERMISSION_DENIED',
    operation: 'create',
    path: '/rooms/ABC123',
    auth: {uid: 'u1', email_verified: true},
    payload: {originalHostUid: 'u2', hostUid: 'u2', lastActorUid: 'u1'},
  },
  {
    id: 'DD-05',
    description: 'Shadow/ghost field injection (isAdmin: true)',
    expected: 'PERMISSION_DENIED',
    operation: 'create',
    path: '/rooms/ABC123',
    auth: {uid: 'u1', email_verified: true},
    payload: {isAdmin: true},
  },
  {
    id: 'DD-06',
    description: 'Orphaned room creation without atomic /members/{uid} creation',
    expected: 'PERMISSION_DENIED',
    operation: 'create',
    path: '/rooms/ABC123',
    auth: {uid: 'u1', email_verified: true},
  },
  {
    id: 'DD-07',
    description: 'Client timestamp forgery (createdAt != request.time)',
    expected: 'PERMISSION_DENIED',
    operation: 'create',
    path: '/rooms/ABC123',
    auth: {uid: 'u1', email_verified: true},
    payload: {createdAt: '2020-01-01T00:00:00Z'},
  },
  {
    id: 'DD-08',
    description: 'Room enumeration via list query on /rooms',
    expected: 'PERMISSION_DENIED',
    operation: 'list',
    path: '/rooms',
    auth: {uid: 'u1', email_verified: true},
  },
  {
    id: 'DD-09',
    description: 'Non-member attempts to read an IN_PROGRESS room',
    expected: 'PERMISSION_DENIED',
    operation: 'get',
    path: '/rooms/ABC123',
    auth: {uid: 'u3', email_verified: true},
  },
  {
    id: 'DD-10',
    description: 'Non-host member attempts privilege escalation by overwriting hostUid',
    expected: 'PERMISSION_DENIED',
    operation: 'update',
    path: '/rooms/ABC123',
    auth: {uid: 'u2', email_verified: true},
    payload: {hostUid: 'u2'},
  },
  {
    id: 'DD-11',
    description: 'Value poisoning on allowed key (invalid phase enum or wrong stateVersion type)',
    expected: 'PERMISSION_DENIED',
    operation: 'update',
    path: '/rooms/ABC123',
    auth: {uid: 'u1', email_verified: true},
    payload: {phase: 'HACKED_PHASE', stateVersion: 'two'},
  },
  {
    id: 'DD-12',
    description: 'Terminal state resurrection after status == CLOSED',
    expected: 'PERMISSION_DENIED',
    operation: 'update',
    path: '/rooms/ABC123',
    auth: {uid: 'u1', email_verified: true},
    payload: {status: 'OPEN'},
  },
];
