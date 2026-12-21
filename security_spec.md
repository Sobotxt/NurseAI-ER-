# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants
1. **Identity & Role Integrity (`user_profiles/{userId}`)**:
   - Document ID `userId` MUST equal `data.uid` and `request.auth.uid` on self-creation.
   - A newly registering non-admin user without a verified matching `role_invites` document is strictly locked to `role: 'user'` (Level 1).
   - Non-admin users can NEVER elevate their own `role` or toggle `active`; only Level 4 `admin` (`isAdmin()`) may update `role` or `active`, and an active admin cannot demote/deactivate themselves.
   - PII (`email`) is strictly isolated: only `isOwner(userId)` or `isAdmin()` may read or list `user_profiles`.
2. **Pre-Assigned Role Invitations (`role_invites/{inviteId}`)**:
   - Only `isAdmin()` can create or update `role_invites`.
   - Reads (`get`/`list`) are strictly scoped to `isAdmin()` or the verified recipient (`resource.data.email == request.auth.token.email`).
3. **Append-Only Audit Logs (`audit_logs/{logId}`)**:
   - `actorUid` MUST match `request.auth.uid` and `actorEmail` MUST match `request.auth.token.email`.
   - `createdAtTs` MUST equal `request.time`.
   - Updates and deletes are unconditionally denied (`false`).
4. **Shift Requests (`shift_requests/{requestId}`)**:
   - Create requires `ownerUid == request.auth.uid`, `status == 'pending'`, and server timestamps.
   - Level 1 owners can only read their own documents (`resource.data.ownerUid == request.auth.uid`) and delete only while `status == 'pending'`.
   - Level 3 Approvers (`approver`) and Level 4 Admins (`admin`) may transition `pending` -> `approved` or `rejected` using allowlisted `affectedKeys().hasOnly(...)`.
   - Once `rejected` or `approved`, Level 1/3 cannot mutate core request fields or reverse terminal status (except Level 2 marking `appliedToSchedule: true` on an `approved` request, or `admin` override).
5. **Shift Swaps (`shift_swaps/{swapId}`)**:
   - Create requires `ownerUid == request.auth.uid`, `status == 'pending_peer'`, and server timestamps.
   - Level 2 Schedulers (`scheduler`) may only transition `pending_peer` -> `accepted_by_scheduler` or `rejected`.
   - Level 3 Approvers (`approver`) may only transition `pending_peer` or `accepted_by_scheduler` -> `approved` or `rejected`.
   - Terminal states (`approved`, `rejected`) lock out further non-admin updates.
6. **Workspaces & Monthly Schedules (`/workspaces/{unitId}` & `/workspaces/{unitId}/months/{monthKey}`)**:
   - Master Gate: `/months/{monthKey}` operations verify `exists(/databases/$(database)/documents/workspaces/$(unitId))`.
   - Level 1 (`user`) and Level 3 (`approver`) cannot mutate schedule cells, staff lists, or criteria.
   - Level 2 (`scheduler`) can edit `schedule`, `savedAt`, `checklistDone`, and unit `staff`/`criteria`, but cannot modify `approval`.
   - Level 3 (`approver`) can only update `approval` (`status`, `approvedBy`, `approvedRole`, `approvedAt`, `updatedByUid`, `updatedAtTs`) on `/months/{monthKey}`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Privilege Escalation on Create (`user_profiles/{uid}`)**:
   `{ uid: "attacker", email: "attacker@gmail.com", role: "admin", active: true, ... }` without invite or bootstrapped admin email -> DENIED.
2. **Self-Privilege Escalation on Update (`user_profiles/{uid}`)**:
   Level 1 user updates `{ role: "approver", updatedAtTs: serverTimestamp() }` -> DENIED (`role` immutable for non-admin).
3. **Shadow Field Injection (`user_profiles/{uid}`)**:
   Create/update with `{ ..., isSuperAdmin: true }` -> DENIED (`hasOnly` check).
4. **PII Cross-User Read (`user_profiles/{otherUid}`)**:
   Level 1/2/3 user performs `getDoc` or `getDocs` on `user_profiles` belonging to another user -> DENIED.
5. **Unverified Email Spoofing (`audit_logs/{id}` / `user_profiles/{uid}`)**:
   Auth token with `email_verified: false` attempts read/write -> DENIED (`isVerifiedUser()` gate).
6. **1MB ID Resource Poisoning (`shift_requests/{1500_char_id}`)**:
   Document ID exceeding 128 chars or containing invalid characters -> DENIED (`isValidId()` gate).
7. **Timestamp Forgery (`shift_requests/{id}`)**:
   Create/update passing client-supplied `createdAtTs` or `updatedAtTs` instead of `request.time` -> DENIED.
8. **Orphaned / Cross-Owner Shift Request (`shift_requests/{id}`)**:
   Level 1 user creates request with `ownerUid: "victimUid"` or `status: "approved"` -> DENIED.
9. **Level 1/2 Unauthorized Request Approval (`shift_requests/{id}`)**:
   Level 1 or Level 2 user updates `status: "approved"` -> DENIED (requires `isApproverOrAdmin()`).
10. **Terminal State Reversal (`shift_swaps/{id}`)**:
    Level 2 or Level 3 attempts to change a swap already at `status: "approved"` back to `pending_peer` -> DENIED.
11. **Level 1/3 Roster Grid Tampering (`workspaces/{unitId}/months/{monthKey}`)**:
    Level 1 user or Level 3 approver attempts to edit `schedule` cells -> DENIED (`isSchedulerOrAdmin()` required).
12. **Level 2 Unauthorized Roster Certification (`workspaces/{unitId}/months/{monthKey}`)**:
    Level 2 scheduler attempts to update `approval.status = "approved"` -> DENIED (`isApproverOrAdmin()` required).
