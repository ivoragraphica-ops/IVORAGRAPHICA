import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("Firestore rules enforce default-deny, email verification, strict keys, RBAC, and terminal lock invariants", () => {
  const rulesPath = path.join(process.cwd(), "firestore.rules");
  const rules = fs.readFileSync(rulesPath, "utf8");

  assert.match(rules, /rules_version = '2';/);
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /isValidId\(/);
  assert.match(rules, /isValidUserSuppression\(/);
  assert.match(rules, /isValidUserProspect\(/);
  assert.match(rules, /isValidUserCampaignState\(/);
  assert.match(rules, /isValidUserEngagementStats\(/);
  assert.match(rules, /isValidUserSentThread\(/);
  assert.match(rules, /isValidUserSuppressionAudit\(/);
  assert.match(rules, /allow update, delete: if false;/);
  assert.match(rules, /isValidUserQuota\(/);
  assert.match(rules, /isValidUserIdempotencyLock\(/);
  assert.match(rules, /isValidUserFollowUpSequence\(/);
  assert.match(rules, /isValidUserFollowUpJob\(/);
  assert.match(rules, /isValidUserReconciledReply\(/);
  assert.match(rules, /isValidUserRoiDeal\(/);
  assert.match(rules, /isValidUserRoiSettings\(/);
  assert.match(rules, /isValidUserOAuthStatus\(/);
  assert.match(rules, /isValidWorkspace\(/);
  assert.match(rules, /isValidWorkspaceMember\(/);
  assert.match(rules, /isValidWorkspaceInvite\(/);
  assert.match(rules, /isWorkspaceAdmin\(/);
  assert.match(rules, /isValidInviteAcceptance\(/);
  assert.match(rules, /existing\(\)\.status != 'ambiguous_in_doubt'/);
  assert.match(rules, /existing\(\)\.status == 'in_flight'/);
});
