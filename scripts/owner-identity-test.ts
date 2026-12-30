import assert from "node:assert/strict";
import { isStaff, viewerIsAdmin } from "../src/lib/auth";
import type { VerifiedIdentity } from "../cursor/identity";

function privateOwner(email: string): VerifiedIdentity {
  return {
    verified: true,
    simulated: false,
    token: "",
    sub: "user:42",
    email,
    emailVerified: Boolean(email),
    name: "Matt",
    idp: { provider: "cursor", sub: "42" },
    stage: "production",
    expiresAt: new Date(Date.now() + 60_000),
    claims: {},
    kind: "person",
    userId: 42,
    appVisibility: "private",
  };
}

async function main() {
const request = new Request("https://print-markup.apps.grok.bot/api/status");

const owner = privateOwner("Matt.Willis@rsswa.com.au");
assert.equal(await viewerIsAdmin(request, owner), true, "private owner email is admin");
assert.equal(await isStaff(owner, request), true, "private owner email is staff");

const teamAdmin: VerifiedIdentity = {
  verified: true,
  simulated: false,
  token: "",
  sub: "user:7",
  email: "admin@example.com",
  emailVerified: true,
  name: "Admin",
  idp: { provider: "cursor", sub: "7" },
  stage: "production",
  expiresAt: new Date(Date.now() + 60_000),
  claims: {},
  kind: "person",
  userId: 7,
  appVisibility: "team",
  teamId: 1,
  teamRole: "admin",
};
assert.equal(await viewerIsAdmin(request, teamAdmin), true, "team admin signal is admin");

console.log("Owner identity checks passed");
}

void main();
