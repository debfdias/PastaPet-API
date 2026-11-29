import { Response } from "express";
import { prisma } from "../lib/prisma";
import { AuthRequest } from "../middleware/auth";
import { accessibleOwnerIds, getAccessiblePet } from "../lib/access";

const actorSelect = { id: true, fullName: true, email: true };
const petSelect = { id: true, name: true };

function paginate(req: AuthRequest) {
  const page = parseInt(req.query.page as string) || 1;
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  return { page, limit, skip: (page - 1) * limit };
}

// GET /api/audit — activity across all pets the user can access
export const getAccountActivity = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ message: "User not authenticated" });
    }

    const ownerIds = await accessibleOwnerIds(userId);
    const { page, limit, skip } = paginate(req);
    const where = { pet: { userId: { in: ownerIds } } };

    const [totalCount, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          actor: { select: actorSelect },
          pet: { select: petSelect },
        },
      }),
    ]);

    const totalPages = Math.ceil(totalCount / limit);
    res.json({
      logs,
      pagination: {
        currentPage: page,
        totalPages,
        totalCount,
        limit,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching activity" });
  }
};

// GET /api/audit/pet/:petId — activity for a single pet
export const getPetActivity = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const { petId } = req.params;
    if (!userId) {
      return res.status(401).json({ message: "User not authenticated" });
    }

    const pet = await getAccessiblePet(userId, petId);
    if (!pet) {
      return res
        .status(404)
        .json({ message: "Pet not found or not owned by user" });
    }

    const { page, limit, skip } = paginate(req);
    const where = { petId };

    const [totalCount, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: { actor: { select: actorSelect } },
      }),
    ]);

    const totalPages = Math.ceil(totalCount / limit);
    res.json({
      logs,
      pagination: {
        currentPage: page,
        totalPages,
        totalCount,
        limit,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Error fetching pet activity" });
  }
};
