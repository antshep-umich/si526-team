import express from "express";
import * as households from "../controllers/households.js";
import { methodNotAllowed } from "../middleware/errors.js";
import { requireHousehold } from "../middleware/household.js";

// Mounted at /api/households behind requireUser (server/app.ts).
//
// Authorization: no route takes a household id. "current" always means the
// household the signed-in user belongs to (requireHousehold), so there is no id to guess.
export const householdsRouter = express.Router();

// Each path ends in methodNotAllowed: other methods get 405 with an Allow header.
householdsRouter.route("/").post(households.create).all(methodNotAllowed);
householdsRouter.route("/join").post(households.join).all(methodNotAllowed);
householdsRouter.route("/current").get(requireHousehold, households.current).all(methodNotAllowed);
householdsRouter
  .route("/current/preferences")
  .get(requireHousehold, households.preferences)
  .put(requireHousehold, households.savePreferences)
  .all(methodNotAllowed);
householdsRouter
  .route("/current/assignment-method")
  .put(requireHousehold, households.assignmentMethod)
  .all(methodNotAllowed);
householdsRouter.route("/current/membership").delete(requireHousehold, households.leave).all(methodNotAllowed);
householdsRouter.route("/current/notices").get(requireHousehold, households.notices).all(methodNotAllowed);
householdsRouter.route("/current/notices/seen").put(requireHousehold, households.noticesSeen).all(methodNotAllowed);
householdsRouter
  .route("/current/manager-election")
  .get(requireHousehold, households.managerElection)
  .all(methodNotAllowed);
householdsRouter
  .route("/current/manager-election/open-to-nomination")
  .put(requireHousehold, households.openToNomination)
  .all(methodNotAllowed);
householdsRouter
  .route("/current/manager-election/accept")
  .post(requireHousehold, households.acceptManager)
  .all(methodNotAllowed);
householdsRouter
  .route("/current/manager-election/step-down")
  .post(requireHousehold, households.stepDownManager)
  .all(methodNotAllowed);
householdsRouter
  .route("/current/management-style")
  .put(requireHousehold, households.managementStyle)
  .all(methodNotAllowed);
householdsRouter
  .route("/current/manager-election/vote")
  .put(requireHousehold, households.managerVote)
  .all(methodNotAllowed);
householdsRouter
  .route("/current/invite-code")
  .post(requireHousehold, households.newInviteCode)
  .all(methodNotAllowed);
