# Firestore Security Rules Specification

## 1. Data Invariants
1. User-owned collections under `/users/{userId}/...` belong strictly to `request.auth.uid == userId`.
2. Every write operation requires a signed-in user with a verified email (`request.auth.token.email_verified == true`).
3. Every document enforces exact key allowlists (`hasAll` + `hasOnly`), bounded string/list lengths, and owner/creator UID integrity.
4. `createdAt`, `userId`, and `ownerUid` are immutable on updates; `createdAt` on create and `updatedAt` on create/update must match `request.time`.
5. Terminal `UserIdempotencyLock` (`sent`, `ambiguous_in_doubt`), terminal `UserFollowUpJob` (`completed`, `cancelled`), and terminal `WorkspaceInvite` (`accepted`, `revoked`) documents cannot transition back to non-terminal states.
6. Workspace members under `/workspaces/{workspaceId}/members/{memberUid}` enforce Master Gate membership checks and prevent privilege escalation: non-admins cannot grant or promote roles, and invite acceptance requires atomic `getAfter()` status transition on `/workspaceInvites/{inviteId}` matching the caller's verified email.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/users/userA/suppressions/s1`.
2. Unauthenticated write on `/users/userA/suppressions/s1`.
3. Cross-tenant `get` or `list` by `userB` on `/users/userA/suppressions`, `/users/userA/followUpJobs`, or `/users/userA/roiDeals`.
4. Unverified email user (`email_verified: false`) attempting `create` on `/users/userA/suppressions/s1` or `/workspaces/ws1`.
5. Identity spoofing: `userA` creating `/users/userA/prospects/p1` with `userId: "userB"`.
6. Shadow/ghost field injection: `userA` creating `/users/userA/roiDeals/d1` with extra `isAdmin: true`.
7. Oversized ID injection (`>128` chars or invalid characters) as `jobId` or `workspaceId`.
8. Oversized payload string (`generatedBody` > 12000 chars) on `UserProspect`.
9. Unbounded `minuteTimestamps` array (`size() > 200`) on `UserQuota` or `recipients` (`size() > 100`) on `UserFollowUpJob`.
10. Timestamp forgery: `createdAt` set to a client-chosen past timestamp instead of `request.time`.
11. Privilege escalation: `Copywriter` member attempting to update their own `/workspaces/ws1/members/{uid}` role to `Workspace Admin` or invite another user.
12. Email spoofing / invite hijack: `userC` attempting to accept a `/workspaceInvites/inv1` addressed to `bob@company.com`.
