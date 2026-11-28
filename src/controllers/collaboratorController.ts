import { Response } from "express";
import { prisma } from "../lib/prisma";
import { AuthRequest } from "../middleware/auth";
import { recordAudit } from "../lib/audit";
import { sendCollaboratorInviteEmail } from "../services/emailService";

// POST /api/collaborators  — invite someone (by email) to my account
export const inviteCollaborator = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const { email } = req.body;

    if (!userId) {
      return res.status(401).json({ message: "User not authenticated" });
    }
    if (!email || typeof email !== "string" || !email.includes("@")) {
      return res.status(400).json({ message: "A valid email is required" });
    }

    const invitedEmail = email.trim().toLowerCase();
    const me = await prisma.user.findUnique({ where: { id: userId } });
    if (!me) {
      return res.status(401).json({ message: "User not found" });
    }
    if (me.email.toLowerCase() === invitedEmail) {
      return res.status(400).json({ message: "You cannot invite yourself" });
    }

    // Already invited? Return the existing record (stable, idempotent).
    const existing = await prisma.collaborator.findUnique({
      where: { ownerId_invitedEmail: { ownerId: userId, invitedEmail } },
    });
    if (existing) {
      return res.status(200).json(existing);
    }

    // Link the member now if an account with that email already exists.
    const invitee = await prisma.user.findFirst({
      where: { email: { equals: invitedEmail, mode: "insensitive" } },
    });

    const collaborator = await prisma.collaborator.create({
      data: {
        ownerId: userId,
        invitedEmail,
        memberId: invitee?.id ?? null,
        status: "PENDING",
      },
    });

    // Email failure shouldn't fail the invite — it can be re-sent.
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3001";
    try {
      await sendCollaboratorInviteEmail(
        invitedEmail,
        me.fullName,
        `${frontendUrl}/collaborators`
      );
    } catch (err) {
      console.error("Failed to send invite email:", err);
    }

    await recordAudit({
      actorId: userId,
      action: "INVITE",
      entityType: "Collaborator",
      entityId: collaborator.id,
      summary: `Invited ${invitedEmail}`,
    });

    res.status(201).json(collaborator);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error inviting collaborator" });
  }
};

// GET /api/collaborators — people I invited to my account
export const getCollaborators = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ message: "User not authenticated" });
    }

    const collaborators = await prisma.collaborator.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: "desc" },
      include: {
        member: { select: { id: true, fullName: true, email: true } },
      },
    });

    res.json({ collaborators });
  } catch (error) {
    res.status(500).json({ message: "Error fetching collaborators" });
  }
};

// DELETE /api/collaborators/:id — revoke a collaborator I own
export const revokeCollaborator = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const { id } = req.params;
    if (!userId) {
      return res.status(401).json({ message: "User not authenticated" });
    }

    const collaborator = await prisma.collaborator.findFirst({
      where: { id, ownerId: userId },
    });
    if (!collaborator) {
      return res.status(404).json({ message: "Collaborator not found" });
    }

    await prisma.collaborator.delete({ where: { id } });

    await recordAudit({
      actorId: userId,
      action: "REVOKE",
      entityType: "Collaborator",
      entityId: id,
      summary: `Removed ${collaborator.invitedEmail}`,
    });

    res.status(204).send();
  } catch (error) {
    res.status(500).json({ message: "Error revoking collaborator" });
  }
};

// GET /api/collaborators/invitations — pending invitations addressed to me
export const getInvitations = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ message: "User not authenticated" });
    }

    const me = await prisma.user.findUnique({ where: { id: userId } });
    if (!me) {
      return res.status(401).json({ message: "User not found" });
    }

    const invitations = await prisma.collaborator.findMany({
      where: { invitedEmail: me.email.toLowerCase(), status: "PENDING" },
      orderBy: { createdAt: "desc" },
      include: {
        owner: { select: { id: true, fullName: true, email: true } },
      },
    });

    res.json({ invitations });
  } catch (error) {
    res.status(500).json({ message: "Error fetching invitations" });
  }
};

// POST /api/collaborators/:id/accept — accept an invitation addressed to me
export const acceptInvitation = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const { id } = req.params;
    if (!userId) {
      return res.status(401).json({ message: "User not authenticated" });
    }

    const me = await prisma.user.findUnique({ where: { id: userId } });
    if (!me) {
      return res.status(401).json({ message: "User not found" });
    }

    const invitation = await prisma.collaborator.findFirst({
      where: {
        id,
        invitedEmail: me.email.toLowerCase(),
        status: "PENDING",
      },
    });
    if (!invitation) {
      return res.status(404).json({ message: "Invitation not found" });
    }

    const accepted = await prisma.collaborator.update({
      where: { id },
      data: { memberId: userId, status: "ACCEPTED", acceptedAt: new Date() },
    });

    await recordAudit({
      actorId: userId,
      action: "ACCEPT",
      entityType: "Collaborator",
      entityId: id,
      summary: `Accepted invitation from owner ${invitation.ownerId}`,
    });

    res.json(accepted);
  } catch (error) {
    res.status(500).json({ message: "Error accepting invitation" });
  }
};
