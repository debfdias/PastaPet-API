import express from "express";
import {
  inviteCollaborator,
  getCollaborators,
  revokeCollaborator,
  getInvitations,
  acceptInvitation,
} from "../controllers/collaboratorController";
import { authenticateToken } from "../middleware/auth";

const router = express.Router();

router.use(authenticateToken);
router.post("/", inviteCollaborator);
router.get("/", getCollaborators);
router.get("/invitations", getInvitations);
router.post("/:id/accept", acceptInvitation);
router.delete("/:id", revokeCollaborator);

export default router;
