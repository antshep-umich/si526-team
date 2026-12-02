# Household management styles (SCRUM-105) and the household manager (SCRUM-62): design

Agreed with Anthony on 2026-12-02, on `Ant-Dev-Schedule` (which has Ankun's SCRUM-62 nominations
and votes from `main`, PR #29). No Figma design: this is a placeholder built from the design
system. Mockups from the session: `.superpowers/brainstorm/92689-1796206768/content/`
(`profile-v8.html`, `create-ballot-house-v2.html`; git-ignored, may be gone). SCRUM-105's story
text was written in the same session and is being copied into Jira by Anthony.

## Why

Households run their chores differently. Some have one person in charge, some want to pick
someone, some want everyone equal. Today the app has one fixed rule (the owner or a chore's
creator edits; anyone edits an unassigned chore) and half of an election (Ankun's votes, with
nothing that turns votes into a manager). SCRUM-105 lets the household pick its **management
style** when it's created, and change it later; SCRUM-62's election is one of the styles.

## Goals

1. **Three management styles**, picked on Create Household and changed later by the owner:
   - **Owner manages**: the owner is the household manager.
   - **Elect a manager**: SCRUM-62's election decides the manager.
   - **No manager**: nobody holds the role; anyone edits and reassigns.
2. **The manager is the only one who edits and reassigns chores** (SCRUM-62 AC10, AC11), in the
   styles that have one. This replaces today's owner-or-creator rule.
3. **Finish SCRUM-62's election**: the invitation, Become household manager, ties, Step down,
   handing the role on when the manager leaves, and the notifications.
4. **Show the role**: the House tab's manager card and the "Household manager" chip in the
   roster (SCRUM-74 AC1, AC3).
5. **The Assigned method belongs to the manager**: only the manager sees and saves it.

## Non-goals

- **Automatic assignment** (Rotate evenly, Match preferences). The setting is saved, nothing acts
  on it. A later story (Anthony, 2026-12-02).
- A notification centre, push or email. Notifications are the existing once-each toast.
- Migrating existing households: production and the dev DB are to hold only the test household
  (Anthony). The column still needs a default (below).
- Owner transfer as a feature. The only owner change is the automatic one when the owner leaves
  (in every style, below).
- Figma designs. Everything here is a placeholder for UX.

## Anti-goals

- **Two managers at once**, even if two invited housemates accept at the same moment (SCRUM-62
  feasibility check).
- **Edit rights enforced only in the interface.** The server checks every edit and reassignment.
- **Losing votes when the style changes.** Votes are hidden and ignored, never deleted, so they
  count again if the household returns to "Elect a manager" (Anthony).
- **A wall of buttons.** Choices are whole-row tap targets with the selection highlighted; no radio
  circles (Anthony, mobile-first).
- Flicker: polled refreshes never show Loading, close an open dropdown, or undo a tap in flight
  (AGENTS.md, as for the House tab and the ballot).

## Constraints

- AGENTS.md rules: six server layers, `requireHousehold` for the household (never an id from the
  request), tokens only, reuse components, copy from the stories, the user is "You", tests tagged
  by story with `ACn:` names, `HttpStatus` constants, error codes the frontend keys on.
- Prisma 7.10.0 pinned; migrations written by hand like the recent ones; the dev DB is shared
  (`migrate deploy` only, never reset).
- Polling every 10 s (`usePolling`) is how changes reach other housemates.
- Acceptance files: `acceptance/SCRUM-105.json` is new; `SCRUM-62.json` gets notes where the team
  changed an AC (AC7, AC10, AC11) until Jira is updated.

## Design (decided)

### The style

A new household-level setting, **"Who manages chores"**, with three values. Labels and
descriptions (placeholder copy, used on Create Household and the profile alike):

| Value | Label | Description |
|---|---|---|
| `owner` | Owner manages | Only the household owner edits and reassigns chores. |
| `election` | Elect a manager | Housemates vote. Only the manager edits and reassigns chores. |
| `none` | No manager | Anyone can edit and reassign any chore. |

**Who is the manager:**

- Owner manages: the owner, always. The owner can't step down; to hand chores over they change
  the style.
- Elect a manager: whoever accepted an invitation or claimed the role (below), or nobody.
- No manager: nobody.

**Who can edit and reassign a chore** (the pencil in a chore's dropdown, `PATCH /api/chores/:id`):

| Style | Who |
|---|---|
| Owner manages | the owner |
| Elect a manager, with a manager | the manager |
| Elect a manager, no manager yet | nobody; the dropdown shows "No Household Manager assigned. Claim role in House tab." where the pencil would be (SCRUM-62 AC13; placement is my reading) |
| No manager | everyone |

In every style anyone can still **add** a chore and choose its first assignee (SCRUM-6). The
current rule (`canEditChore` in `shared/chores.ts`: owner, creator, or anyone for an unassigned
chore) is retired, including the SCRUM-75 "anyone may edit an unassigned chore" part: an
unassigned chore follows the same rule as any other. A reassignment notifies the previous and the
new assignee.

### Create Household

Under "Household Name", a **"Who manages chores"** group of the three option cards (the profile's
method-card style: whole card is the button, selected card filled), **none selected** (Anthony).
Under the cards: "You can change this later on your profile." Tapping "Create a household" with no
choice shows **"Choose who manages chores."** on the group (placeholder copy, also SCRUM-105's
error AC). `POST /api/households` takes the style; the server rejects a missing or unknown one
(422 `VALIDATION_ERROR`).

### House tab: the manager card

Above Housemates, as today, by style and state:

- **Owner manages**: the owner's name. No buttons.
- **Elect a manager, no manager**: "No Household Manager assigned" and **Become household manager**
  for every housemate (SCRUM-62 AC9; anyone can claim). For the housemate(s) with the most votes
  the card says so ("You have the most votes", "Your housemates voted for you…").
- **Elect a manager, with a manager**: the manager's name. (Step down is on the manager's
  profile only, Anthony 2026-12-02.) A housemate who has the invitation (they overtook the manager, AC4) sees Become household manager.
- **No manager**: **no card at all**; the housemates list follows the header (Anthony).

The manager's roster row has the "Household manager" chip (SCRUM-74 AC1), in every style that
has a manager.

### Profile

Mockup `profile-v8.html` (cases A–D). Top to bottom:

1. **Profile Information**: the avatar row as today (role line adds " · Household manager" for
   whoever holds the role). **"Edit Profile" moves to the top right of the Name and Email block**
   (Anthony), removing the stacked button row.
2. **Set chore preferences**: unchanged.
3. **Household manager** (Ankun's section), **only in "Elect a manager" households**:
   - A card at the top when it applies: the invitation ("You have the most votes", the text,
     **Become household manager**, and "Not interested? Turn off Open to nomination below."), or,
     for the manager, "You" with the chip and "You can step down from the House tab."
   - **"Your vote"**: one row showing who you voted for (or that you haven't), which drops down
     (with `Collapse`, chevron turning) the ballot: housemates open to nomination, never you, each
     a whole-row button with initials, name and vote count; your vote is the highlighted row and
     says "Your vote". Tapping another row moves the vote. This replaces the "Nominate household
     manager" button and the outline-button list (Anthony picked the folded version).
   - **Open to nomination** switch last, as Ankun built it.
4. **Set household manager preferences** (the Assigned method), **only for the manager**. Owner
   manages: the owner. No manager: nobody. Replaces "Only the household owner can change this."
5. **Who manages chores** (new): the three cards with the current one selected. The owner changes
   and saves (Save / Cancel, as the other sections); everyone else sees it disabled with "Only the
   household owner can change this." On save: toast "Household preferences saved." for the owner.
6. Appearance, Leave household: unchanged.

### No Decline

The invitation has **no Decline** (changes SCRUM-62 AC7; Anthony). Turning off "Open to
nomination" is how someone says no: it already removes them from the ballot and clears the votes
for them, so the next nominee is invited. An invitation stays until it's accepted, the person
opts out, or it stops applying (they lose the lead, or someone else accepts).

### The election (SCRUM-62), how it decides

- **Invited** = in an election household, open to nomination, and with strictly the most votes
  among those open, and (if there is a manager) strictly more than the manager (AC3, AC4, AC5).
  Ties for the lead with no manager: everyone tied is invited; the first to accept wins (AC8).
  Ties with the manager: nobody is invited (AC5). Zero votes invites nobody.
- With **no manager**, everyone may also **claim** the role directly (AC9); the invitation only
  adds the "most votes" wording and the notification.
- **Accepting / claiming**: the person becomes manager; the previous manager (if any) loses it.
  One transaction, guarded so a second acceptance fails cleanly (AC6, anti-goal above).
- **Step down** (on the manager's profile, in place of their Open to nomination switch;
  Anthony, 2026-12-02): no manager, their nomination turns off, and the top remaining nominee is
  invited (AC12).
- **The manager leaves** (SCRUM-75) or deletes their account: no manager; the next nominee is
  invited, or the household is in the no-manager state (AC14).
- Invitations are best **derived from votes** rather than stored, so they can't go stale (my call;
  the builder may store them if notifications need it).

### Changing the style later

Only the owner, from the profile. The change, any role handoff and the notifications succeed or
fail together.

- **To Owner manages**: the owner becomes manager; a previous elected manager loses the role and
  is notified.
- **To Elect a manager**: starts with **no manager**; kept votes count again, so an invitation may
  follow at once.
- **To No manager**: nobody is manager.
- **Away from Elect a manager**: votes and Open to nomination are **kept but hidden and ignored**.
- Everyone else is notified: "[Name] changed who manages chores."

### The owner leaves

In **every** style, the housemate who has been in the household longest (earliest `joinedAt`)
becomes owner (Anthony, 2026-12-02), so someone can always change the style. In "Owner manages"
they also become manager; in "Elect a manager" the manager role is untouched unless the owner
held it (then the election rules for a leaving manager apply). Everyone is notified. This replaces
TECH_SPEC §11's "an owner who leaves isn't replaced". The last member leaving still deletes the
household.

### Notifications

The SCRUM-75 notice toast, shown once to each person it's for (Anthony: the toast is enough).
Placeholder wording:

| When | Who sees it | Message |
|---|---|---|
| Someone becomes manager | everyone else | "[Name] is now the household manager." |
| A manager is replaced | the previous manager | "You're no longer the household manager." |
| You're invited | the invited housemate(s) | "Your housemates voted for you to manage chores." |
| A chore is reassigned | the previous and new assignee | "[Chore] was reassigned to you." / "[Chore] was reassigned to [Name]." |
| The style changes | everyone but the owner | "[Name] changed who manages chores." |
| The owner leaves | everyone | "[Name] is now the household owner." (Owner manages: "…owner and manager.") |

Some of these are for one person, so notices need an optional recipient (today every notice goes
to the whole household).

### Errors

- A vote, role change or chore edit fails: "Something went wrong. Please try again." (SCRUM-62
  AC15, as Ankun's section already does).
- The style fails to save: "Changes not saved. Please try again." (SCRUM-72's wording); the
  previous choice stays.
- Someone who may not edit tries anyway (stale screen, direct API call): 403 with a code the
  chore form maps to the AC15 message.

### Test household

`server/seed/testHouse.ts` re-seeds Test_House_Data as **Elect a manager**, with **the owner
(Test_User) as the manager**, holding every vote: each other member votes for the owner (Anthony,
2026-12-02). Everyone is open to nomination.

## Left to the builder (my calls, flagged for Anthony)

- **Data shape**: e.g. a `ManagementStyle` enum on `Household` (default `election`, the closest to
  today's story) and the manager stored as a role or a `managerId` on `Household`. The default only
  matters for the migration; Create Household always sends a value.
- Whether invitations are derived or stored; how the "one manager" guarantee is enforced (a unique
  constraint, or a conditional update inside the transaction).
- Endpoint names and shapes (accept/claim, step down, change style), and whether the election
  endpoint returns the style, manager and invitation state or the household does. Follow AGENTS.md
  "Adding an endpoint".
- How `canEditChore` is replaced (it's shared by the app and the server; keep one function).
- Exact spacing; component reuse (`DetailsPanel`'s pencil, `Collapse`, `TabFilter`-style cards).
- Docs: README Conflicts rows for: no Decline (SCRUM-62 AC7), the AC13 placement, the edit rule
  change (SCRUM-7 AC11, SCRUM-75's unassigned rule), "Edit Profile" placement, the manager-only
  Assigned method (row 37), no card for No manager (SCRUM-74 AC3), placeholder copy; AGENTS.md
  current state; TECH_SPEC §5–§7 and §11.
- `.superpowers/` goes in `.gitignore`.

## Tests

- `acceptance/SCRUM-105.json` from the story text; tagged tests for each AC tests can reach.
- SCRUM-62: tagged tests for AC3–AC14 that still apply (AC7 becomes a note: replaced by opting
  out); un-skip SCRUM-74 AC3 and SCRUM-75 AC6/AC7 tests waiting on SCRUM-62.
- Server: route, service and model tests for the style, the election rules (ties, overtaking, step
  down, leaving, concurrent accept), edit permission per style, notices with recipients.
- Web: Create Household, the profile sections per style and role, the ballot, the House card per
  state, the chore dropdown's pencil per style.
- e2e: create a household with a style; an election from vote to manager across two users.
