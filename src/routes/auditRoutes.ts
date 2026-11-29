import express from "express";
import {
  getAccountActivity,
  getPetActivity,
} from "../controllers/auditController";
import { authenticateToken } from "../middleware/auth";

const router = express.Router();

router.use(authenticateToken);
router.get("/", getAccountActivity);
router.get("/pet/:petId", getPetActivity);

export default router;
