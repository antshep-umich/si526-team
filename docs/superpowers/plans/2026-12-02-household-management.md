# Household management styles and the household manager: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Households pick who manages chores (owner, an elected manager, or nobody); the manager
is the only one who edits and reassigns chores; SCRUM-62's election is finished.

**Architecture:** One pure rules module (`shared/management.ts`) decides who the manager is, who
is invited and who may edit, and is used by both the server and the app. The database gains a
style and an elected manager on `Household`, and notices gain a recipient, an actor and a chore
name. Services compute every role change and its notices, and models write each change with its
notices in one transaction.

**Tech Stack:** Express 5, Prisma 7.10.0 (pinned), Postgres, React 19, CSS Modules, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-household-management-design.md`

## Global Constraints

- Work on `Ant-Dev-Schedule`; one PR to `main` at the end (Anthony). Commit per task.
- AGENTS.md rules: six layers (`server/architecture.test.ts`), no household id from requests,
  `HttpStatus` constants, tokens only, `.js` imports in server/shared, `.ts(x)` in `src/`,
  `erasableSyntaxOnly` (no enums: `as const` objects), tests tagged by story with `ACn:` names.
- Prisma 7.10.0: write the migration SQL by hand in `prisma/migrations/20261202120000_add_management_style/`,
  apply with `npx prisma migrate deploy` (never `migrate reset` or `migrate dev` on drift).
- Style values `owner` | `election` | `none`; labels/descriptions exactly:
  - "Owner manages" / "Only the household owner edits and reassigns chores."
  - "Elect a manager" / "Housemates vote. Only the manager edits and reassigns chores."
  - "No manager" / "Anyone can edit and reassign any chore."
- Copy (exact): "Who manages chores", "You can change this later on your profile.",
  "Choose who manages chores.", "Only the household owner can change this.",
  "No Household Manager assigned", "No Household Manager assigned. Claim role in House tab.",
  "Become household manager", "Step down", "You have the most votes",
  "Your housemates voted for you. Do you want to manage [Household]'s chores?",
  "Not interested? Turn off Open to nomination below.", "You can step down from the House tab.",
  "Your vote", "Household manager" (chip), "Household preferences saved.",
  "Changes not saved. Please try again.", "Something went wrong. Please try again."
- Notice messages (exact): "[Name] is now the household manager.",
  "You're no longer the household manager.", "Your housemates voted for you to manage chores.",
  "[Chore] was reassigned to you.", "[Chore] was reassigned to [Name].",
  "[Name] changed who manages chores.", "[Name] is now the household owner.",
  "[Name] is now the household owner and manager.", plus the existing "[Name] left the household."
- Selection lists: the whole row is the button, no radio circles, the chosen row highlighted.

## Review Focus

1. **Two people accept at once** → exactly one becomes manager; the other gets 409
   `MANAGER_ROLE_UNAVAILABLE` and the screen refreshes. Test in Task 3 (model) and Task 4 (route).
2. **A stale screen edits a chore after losing the right** (manager replaced, style changed) →
   403 `NOT_ALLOWED_TO_EDIT`; the form shows "Something went wrong. Please try again." Task 4, Task 6.
3. **The owner leaves** in each style → the longest-standing member becomes owner; in "Owner
   manages" they're manager; an elected manager who leaves leaves no manager. Task 4.
4. **Votes survive style changes**: election → none → election gives the same counts and invites
   the same leader again. Task 4.
5. **Notices reach the right people once**: the actor never sees their own household-wide notice;
   targeted notices reach only their recipient. Task 3 (`findNoticesFor`), Task 4.

---

### Task 1: The rules (`shared/management.ts`, `canEditChore`)

**Files:**
- Create: `shared/management.ts`, `shared/management.test.ts`
- Modify: `shared/chores.ts:55-66` (`canEditChore`), `shared/chores.test.ts` (if it tests it; else add cases to `shared/management.test.ts`)

**Interfaces:**
- Produces:
  - `MANAGEMENT_STYLES: readonly { id: ManagementStyle; label: string; description: string }[]` (order: owner, election, none)
  - `type ManagementStyle = "owner" | "election" | "none"`
  - `parseManagementStyle(value: unknown): ManagementStyle | null`
  - `managerOf(h: { managementStyle: ManagementStyle; ownerId: string | null; electedManagerId: string | null }): string | null`: owner → ownerId; election → electedManagerId; none → null
  - `invitedMembers(members: { userId: string; openToNomination: boolean; voteFor: string | null }[], managerId: string | null): string[]`
  - `canEditChore(h: { managementStyle: ManagementStyle; managerId: string | null }, userId: string): boolean`: none → true, else `userId === managerId` (replaces the old signature; the chore no longer matters)

- [ ] **Step 1: Write the failing tests** in `shared/management.test.ts` (tags `SCRUM-105`, `SCRUM-62`)
  - `parseManagementStyle`: accepts the three ids, rejects `"manager"`, `""`, `null`, `1`.
  - `managerOf`: `{owner, ownerId:"ana", electedManagerId:"ben"}` → `"ana"`; election → `"ben"`; none → `null`.
  - `invitedMembers` (votes counted from `voteFor`, only among `openToNomination` members):
    - no manager, ana 2 votes, ben 1 → `["ana"]` (AC3)
    - no manager, ana 1, ben 1 → `["ana","ben"]` (AC8)
    - nobody has votes → `[]`
    - manager ben with 1, ana 2 → `["ana"]` (AC4); manager ben 2, ana 2 → `[]` (AC5)
    - a member with the most votes who isn't open → not invited (votes for them are ignored)
    - the manager never appears in the result
  - `canEditChore`: none → true for anyone; owner/election → only `managerId`; election with `managerId: null` → false for everyone.
- [ ] **Step 2: Run** `npx vitest run shared` → FAIL (module missing).
- [ ] **Step 3: Implement** `shared/management.ts` and replace `canEditChore` in `shared/chores.ts` (export it from there, importing the type from `./management.js`). Fix its two callers' compile errors only enough to compile (Task 4 and Task 6 do them properly): leave them for those tasks if typecheck isn't run yet.
- [ ] **Step 4: Run** `npx vitest run shared` → PASS.
- [ ] **Step 5: Commit** "Management style rules: who manages, who is invited, who edits (SCRUM-105, SCRUM-62)".

### Task 2: Database and models

**Files:**
- Modify: `prisma/schema.prisma`, `server/models/households.ts`, `server/models/memberships.ts`, `server/models/notices.ts`, `server/test/fakeModels.ts`, `server/models/leave.test.ts`, `server/models/households.test.ts`
- Create: `prisma/migrations/20261202120000_add_management_style/migration.sql`

**Interfaces:**
- Consumes: `ManagementStyle` (Task 1).
- Produces:
  - Schema: `enum ManagementStyle { owner election none }`; `Household.managementStyle ManagementStyle @default(election)`; `Household.managerId String?` (relation "HouseholdManager" to `User`, `onDelete: SetNull`, indexed); `HouseholdNoticeKind` gains `manager_changed`, `manager_replaced`, `manager_invited`, `chore_reassigned_to_you`, `chore_reassigned_away`, `style_changed`, `owner_changed`, `owner_and_manager_changed`; `HouseholdNotice` gains `recipientId String?` (FK user, Cascade), `actorId String?` (no FK; a plain id), `choreName String?`.
  - `type NoticeInput = { kind: HouseholdNoticeKind; personName: string; recipientId?: string; actorId?: string; choreName?: string }` (exported from `models/notices.ts`)
  - `createHouseholdWithOwner(data: { name; inviteCode; ownerId; managementStyle: ManagementStyle })`
  - `setManagementStyle(householdId: string, style: ManagementStyle, notices: NoticeInput[]): Promise<Household>`: sets style **and** `managerId: null`, writes notices, one transaction
  - `setElectedManager(householdId: string, expectedManagerId: string | null, managerId: string | null, notices: NoticeInput[]): Promise<boolean>`: `updateMany where { id, managementStyle: "election", managerId: expectedManagerId }`; false (writing nothing) when count is 0; notices only when it succeeds; one transaction
  - `removeMembership(userId: string, after: { newOwnerId: string | null; clearManager: boolean; notices: NoticeInput[] }): Promise<{ householdDeleted: boolean }>`: as today, plus: promote `newOwnerId` to `role: "owner"`, set `managerId: null` when `clearManager`, write `notices` (in addition to `member_left`)
  - `setOpenToNomination(userId, open, notices: NoticeInput[])`, `setManagerVote(userId, householdId, nomineeId, notices: NoticeInput[])`: write notices in their transaction (vote: only when it saves)
  - `findNoticesFor(householdId: string, userId: string, after: Date): Promise<HouseholdNotice[]>` replaces `findNoticesAfter`: `createdAt > after AND (recipientId = userId OR (recipientId IS NULL AND (actorId IS NULL OR actorId <> userId)))`, oldest first
  - `createNotices(householdId: string, notices: NoticeInput[]): Promise<void>` (for chore reassignments)

- [ ] **Step 1: Write the migration SQL** by hand: `CREATE TYPE "ManagementStyle"`; `ALTER TABLE "Household" ADD COLUMN "managementStyle" … NOT NULL DEFAULT 'election', ADD COLUMN "managerId" TEXT` + FK to `"user"("id") ON DELETE SET NULL` + index; `ALTER TYPE "HouseholdNoticeKind" ADD VALUE …` (one per new kind); `ALTER TABLE "HouseholdNotice" ADD COLUMN "recipientId" TEXT, "actorId" TEXT, "choreName" TEXT` + FK recipient → user `ON DELETE CASCADE` + index. Match the schema exactly (compare with `npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script` against a shadow DB only if one is configured; otherwise review by eye).
- [ ] **Step 2: Run** `npx prisma generate` and `npx prisma migrate deploy` → "All migrations have been successfully applied." Then `npx prisma migrate status` → up to date, no drift.
- [ ] **Step 3: Write failing model tests** in `server/models/leave.test.ts` / `households.test.ts` (stub Prisma, as those files do):
  - `setElectedManager` calls `updateMany` with `{ where: { id: "h1", managementStyle: "election", managerId: null }, data: { managerId: "ben" } }`, returns `true` on count 1 and creates the notices; returns `false` and creates none on count 0.
  - `setManagementStyle` updates `{ managementStyle: "none", managerId: null }` and creates notices in the same transaction.
  - `removeMembership("ana", { newOwnerId: "ben", clearManager: true, notices: [n] })` updates ben to owner, clears `managerId` where `managerId: "ana"`, creates `member_left` and `n`.
  - `findNoticesFor` passes the where clause above.
- [ ] **Step 4: Implement the models**, then update `fakeModels.ts` to the same signatures and behaviour (households get `managementStyle`, `managerId`; notices get `recipientId`, `actorId`, `choreName`; `findNoticesFor` filters the same way; `setElectedManager` compares `managerId` like the real one).
- [ ] **Step 5: Run** `npx vitest run server/models` → PASS. `npm run typecheck` may still fail in services (Task 4).
- [ ] **Step 6: Commit** "Management style, elected manager and targeted notices in the database".

### Task 3: Services: household, style, election, leaving, chores, notices

**Files:**
- Create: `server/services/management.ts` (style changes, accept/claim, step down, invitation notices), `server/services/management.test.ts`
- Modify: `server/services/households.ts` (create takes a style; leave promotes the owner), `server/services/managerElection.ts` (response adds manager and invitations; vote/opt-out send invitation notices), `server/services/preferences.ts` (assignment method: manager only), `server/services/chores.ts` (`editChore`: new rule + reassignment notices), `server/services/notices.ts` (`findNoticesFor`), `server/services/errors.ts`, `server/middleware/errors.ts`

**Interfaces:**
- Consumes: Task 1 rules, Task 2 models.
- Produces:
  - `ServiceErrorCode` gains `MANAGER_ROLE_UNAVAILABLE` → 409 CONFLICT ("Someone else became household manager first." / "You aren't invited to become household manager.").
  - `householdRules(h: HouseholdWithMembers): { managementStyle; ownerId: string | null; managerId: string | null; invitedUserIds: string[] }` (in `services/management.ts`; `invitedUserIds` is `[]` unless style is `election`)
  - `createHousehold(userId, name, managementStyle: unknown)`: VALIDATION_ERROR "Choose who manages chores" when `parseManagementStyle` fails.
  - `saveManagementStyle(membership, input: unknown): Promise<HouseholdWithMembers>`: owner only (FORBIDDEN); same style → no-op, no notices; else notices: `style_changed` (personName owner, actorId owner); to `owner` with a previous elected manager ≠ owner → `manager_replaced` to them; to `election` → `manager_invited` to each newly invited member (`invitedMembers` on the kept votes, manager null).
  - `becomeManager(membership): Promise<ManagerElection>`: style must be `election`; allowed when there's no manager, or the member is in `invitedUserIds`; otherwise `MANAGER_ROLE_UNAVAILABLE`. `setElectedManager(h, currentManagerId, me, notices)`; false → `MANAGER_ROLE_UNAVAILABLE`. Notices: `manager_changed` (personName me, actorId me); previous manager → `manager_replaced`.
  - `stepDown(membership): Promise<ManagerElection>`: only the elected manager (else FORBIDDEN); `setElectedManager(h, me, null, notices)` with `manager_invited` to each member invited once the manager is gone (AC12).
  - Invitation notices on vote and opt-out: compute `invitedUserIds` before and after (from the household read + the change applied in memory); `manager_invited` to each newly invited member, passed to the model write.
  - `leaveHousehold(membership)`: `newOwnerId` = earliest-joined other member when the leaver is owner; `clearManager` when the leaver is the elected manager; notices: `owner_changed` or, in `owner` style, `owner_and_manager_changed` (personName new owner); `manager_invited` to members invited after the leaver is gone (election, when the leaver was the manager or their votes mattered).
  - `getManagerElection` response adds `managementStyle`, `managerId`, `invitedUserIds`.
  - `saveAssignmentMethod`: allowed only when `householdRules(h).managerId === membership.userId` (FORBIDDEN "Only the household manager can change how chores are assigned").
  - `editChore`: FORBIDDEN-by-`NOT_ALLOWED_TO_EDIT` unless `canEditChore({managementStyle, managerId}, userId)` (message "Only the household manager can edit chores."). If the assignee changed: `chore_reassigned_to_you` to the new assignee, `chore_reassigned_away` (personName new assignee) to the previous one, both with `choreName` and `actorId` editor; none to the editor themself.
  - `unseenNotices(membership)` uses `findNoticesFor`.

- [ ] **Step 1: Write failing service tests** in `server/services/management.test.ts` with the fake models (tags `SCRUM-105`, `SCRUM-62`), one `it` per rule above, e.g.:
  - "AC6: accepting makes them manager and notifies everyone else and the previous manager"
  - "two accepts at once: the second gets MANAGER_ROLE_UNAVAILABLE" (call `becomeManager` twice with the same stale expected manager)
  - "AC12: stepping down leaves no manager and invites the top remaining nominee"
  - "AC14: the manager leaving invites the next nominee"; "owner leaving: the longest-standing member becomes owner (each style)"
  - "switching away from election keeps votes; switching back invites the same leader"
  - "only the manager changes the assigned method"
- [ ] **Step 2: Run** `npx vitest run server/services` → FAIL.
- [ ] **Step 3: Implement** the services listed. Keep `canEditChore` the only edit rule.
- [ ] **Step 4: Run** `npx vitest run server/services` → PASS. Existing `chores.test.ts` cases for the old owner/creator rule are rewritten to the new rule (they were the old rule's tests, not AC tests: SCRUM-7 AC11's edit rights now follow SCRUM-105).
- [ ] **Step 5: Commit** "Management style and manager election rules in the services".

### Task 4: API: routes, controllers, shared types, route tests

**Files:**
- Modify: `shared/api.ts`, `server/controllers/households.ts`, `server/routes/households.ts`, `server/routes/managerElection.test.ts`, every server test that posts `/api/households` (add `managementStyle`), `TECH_SPEC.md` §6
- Create: `server/routes/management.test.ts`

**Interfaces:**
- Produces (shared/api.ts):
  - `HouseholdResponse` adds `managementStyle: ManagementStyle; managerId: string | null; invitedUserIds: string[]`
  - `HouseholdNotice.kind` is the full union; adds `choreName: string | null`
  - `ManagerElectionResponse` adds `managementStyle`, `managerId`, `invitedUserIds`
  - `CreateHouseholdRequest { name: string; managementStyle: ManagementStyle }`, `ManagementStyleRequest { managementStyle: ManagementStyle }`
- Endpoints:
  - `POST /api/households { name, managementStyle }` (422 without a valid style)
  - `PUT /api/households/current/management-style { managementStyle }` → 200 household (403 non-owner)
  - `POST /api/households/current/manager-election/accept` → 200 election (409 `MANAGER_ROLE_UNAVAILABLE`)
  - `POST /api/households/current/manager-election/step-down` → 200 election (403 not the manager)
  - `PUT …/assignment-method` → 403 unless manager

- [ ] **Step 1: Write failing route tests** `server/routes/management.test.ts` (tags `SCRUM-105`, `SCRUM-62`), AC-named where an AC applies:
  - SCRUM-105: creating without a style → 422 `VALIDATION_ERROR`; with each style → 201 and `managementStyle`, `managerId` (owner style: creator; others: null); owner changes style → 200; member → 403; style change notices reach members but not the owner (`GET …/notices`).
  - SCRUM-62 AC3/AC4/AC5/AC6/AC8/AC9/AC12/AC14 through the endpoints; concurrent accept → one 200, one 409.
  - Editing a chore per style: owner style member → 403; none → 200; election no manager → 403; election manager → 200; reassignment notices to old and new assignee only.
- [ ] **Step 2: Run** `npx vitest run server/routes` → FAIL.
- [ ] **Step 3: Implement** controllers (`bodyText(req, "managementStyle")`, `HttpStatus` constants) and routes (each `.all(methodNotAllowed)`), `toHouseholdResponse` with `householdRules`, the notices controller with `choreName`. Add `managementStyle: "election"` to the other server tests' household creation.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run --project server` → PASS (architecture test included).
- [ ] **Step 5: Update TECH_SPEC §5–§7, §11** (style, manager, notices, endpoints, the owner-leaving rule) and commit "API for management style, accepting and stepping down".

### Task 5: App API helpers, notices and Create Household

**Files:**
- Modify: `src/api/households.ts` (`createHousehold(name: string, managementStyle: ManagementStyle)`, `saveManagementStyle(style): Promise<HouseholdResult>`), `src/api/managerElection.ts` (`becomeManager()`, `stepDown()`), `src/useHouseholdNotices.ts` (`noticeMessage` for every kind), `src/screens/CreateHousehold.tsx` (+ `.module.css` if needed), tests: `src/api/api.test.ts`, `src/useHouseholdNotices.test.ts`, `src/screens/households.test.tsx`, and every test fixture `Household` (add `managementStyle`, `managerId`, `invitedUserIds`)
- Create: `src/components/OptionCards.tsx` + `.module.css`: the whole-card single-choice list (`role="radiogroup"`, each card `role="radio"` `aria-checked`, name + description, selected filled, `disabled`, optional `error`), reused by Create Household and the profile's two option sections (move the profile's `.option/.methodOption/.selected` look here)

**Interfaces:**
- Produces: `OptionCards<T extends string>({ label, options: { id: T; label: string; description: string }[], value: T | null, onChange(T), disabled?, error? })`

- [ ] **Step 1: Failing tests**: `noticeMessage` for each kind returns the exact Global Constraints text (`chore_reassigned_away` uses `personName`; `chore_reassigned_to_you` uses `choreName`); Create Household (tag `SCRUM-105`): "AC1: offers three options with none selected", selecting a card checks it, "Create a household" with no choice shows "Choose who manages chores." and doesn't call the API, a choice sends `createHousehold("Maple St House", "election")`.
- [ ] **Step 2: Run** `npx vitest run src/screens/households.test.tsx src/useHouseholdNotices.test.ts src/api` → FAIL.
- [ ] **Step 3: Implement**; `CreateHousehold` puts `OptionCards` labelled "Who manages chores" under the name, then the hint.
- [ ] **Step 4: Run** the same → PASS; `npm run typecheck` → PASS.
- [ ] **Step 5: Commit** "Create Household asks who manages chores".

### Task 6: The chore dropdown follows the style

**Files:**
- Modify: `src/screens/ChoreItem.tsx`, `src/components/ChoreCard.tsx` (`ChoreCardPanel.editNote?: string`), `src/components/DetailsPanel.tsx` (render a muted `note` where the link goes), `src/screens/EditChore.tsx` comment, `src/screens/ChoreForm.tsx` (`NOT_ALLOWED_TO_EDIT` → "Something went wrong. Please try again."), tests in `src/screens/Home.test.tsx` / `ChoreItem` tests

- [ ] **Step 1: Failing tests** (tag `SCRUM-62`): "AC10: the manager sees the pencil"; "AC11: a housemate who isn't the manager sees no pencil"; "AC13: in an election with no manager the dropdown says 'No Household Manager assigned. Claim role in House tab.'"; (tag `SCRUM-105`) no-manager household: everyone sees the pencil.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** with `canEditChore({ managementStyle: household.managementStyle, managerId: household.managerId }, userId)`. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** "Chore editing follows who manages chores".

### Task 7: House tab manager card

**Files:**
- Modify: `src/screens/House.tsx`, `src/screens/House.module.css`, `src/screens/House.test.tsx`, `src/App.tsx` (pass `onHouseholdChange` to House so App's household refreshes after accepting or stepping down)

- [ ] **Step 1: Failing tests** (tags `SCRUM-74`, `SCRUM-62`, `SCRUM-105`): owner style card shows the owner's name, no buttons; election without manager shows "No Household Manager assigned" and "Become household manager" for everyone (AC9), "You have the most votes" for the invited; election with manager shows the name, the chip on the manager's row (SCRUM-74 AC1), "Step down" only for the manager; an invited housemate with a manager in place sees "Become household manager" (AC4); no-manager style has no manager card (no "Household manager" region); un-skip SCRUM-74 AC3. Accept → calls `becomeManager`, refreshes; 409 → refreshes, shows nothing new; other failure → "Something went wrong. Please try again."
- [ ] **Step 2–4:** run → FAIL, implement (the card stays the existing `.card.manager`; buttons are `Button` primary / `DetailsLink` "Step down"), run → PASS.
- [ ] **Step 5: Commit** "House tab: the manager card in each management style".

### Task 8: Profile

**Files:**
- Modify: `src/screens/Profile.tsx`, `src/screens/Profile.module.css`, `src/screens/ManagerNominationSection.tsx`, `src/screens/ManagerNominationSection.test.tsx`, `src/screens/Profile.test.tsx`
- Create: `src/screens/ManagementStyleSection.tsx` ("Who manages chores")

- [ ] **Step 1: Failing tests:**
  - Profile Information: "Edit Profile" comes after Name and Email in the same block (DOM order), not before; role line adds " · Household manager" for the manager.
  - `ManagementStyleSection` (tag `SCRUM-105`): owner sees enabled cards with the current style checked, Save calls `saveManagementStyle` and shows "Household preferences saved."; a failure shows "Changes not saved. Please try again." and keeps the old choice; a member sees disabled cards and "Only the household owner can change this."
  - "Set household manager preferences" renders only for the manager (owner style: owner; election: elected manager; none: nobody).
  - `ManagerNominationSection` renders only in election households; (tag `SCRUM-62`) invited: the card with "You have the most votes", "Become household manager" and "Not interested? Turn off Open to nomination below." and no "Decline"; manager: "You", the chip and "You can step down from the House tab."; "Your vote" row shows the chosen name (or "No vote yet"), opening it lists housemates as whole-row `role="radio"` buttons without the signed-in user, the chosen one `aria-checked="true"`; tapping another saves the vote (AC1 updated); "Open to nomination" comes after the ballot. Ankun's AC1/AC2/AC15 tests are updated to the new markup, keeping their AC names.
- [ ] **Step 2–4:** run → FAIL, implement (`OptionCards` for both option sections; the ballot rows reuse the House roster row look with a `.chosen` fill), run → PASS.
- [ ] **Step 5: Commit** "Profile: who manages chores, the folded ballot, manager-only assignment method".

### Task 9: Seed, acceptance files, docs, e2e

**Files:**
- Modify: `server/seed/testHouse.ts` (+ `testHouse.test.ts`), `acceptance/SCRUM-62.json` (notes on AC7, AC10, AC11, AC13), `e2e/helpers.ts`, `e2e/household.e2e.test.ts`, `README.md` (Conflicts rows: no Decline; AC13 placement; edit rule replaces SCRUM-7 AC11's and SCRUM-75's unassigned rule; Edit Profile placement; Assigned method manager-only (row 37); no card for No manager (SCRUM-74 AC3); placeholder copy and toasts; row 60 updated), `AGENTS.md` (repo map, data, current state, last updated), `.gitignore` (`.superpowers/`)
- Create: `acceptance/SCRUM-105.json` (the story's ACs as Anthony gave them to Jira, with the owner-leaves AC in its revised wording), `e2e/management.e2e.test.ts`

- [ ] **Step 1:** Seed: household `managementStyle: "election"`, `managerId: ids.you`; each other member `managerVoteForId: ids.you`; everyone `openToNomination: true`. Test: the seed writes those values.
- [ ] **Step 2:** e2e (tag `SCRUM-105`, `SCRUM-62`): create a household choosing "Elect a manager"; a second user joins and votes for the first; the first sees "You have the most votes" on the House tab, becomes manager; the second sees the chip and no pencil on a chore. `e2e/helpers.ts` chooses a style when creating.
- [ ] **Step 3: Run** `npm run typecheck && npm test && npm run test:e2e` → all PASS (`npm run seed:test-house` once to check the seed against the dev DB).
- [ ] **Step 4: Commit** "Test household as an election; acceptance files, docs and e2e for management styles".
