import { prisma } from "./prisma";

/**
 * The set of user ids whose pets `userId` may act on: themselves, plus every
 * owner who has an accepted collaboration with them. This is the single source
 * of truth for shared access — controllers filter pets by `userId IN (...)`.
 */
export async function accessibleOwnerIds(userId: string): Promise<string[]> {
  const collaborations = await prisma.collaborator.findMany({
    where: { memberId: userId, status: "ACCEPTED" },
    select: { ownerId: true },
  });
  return [userId, ...collaborations.map((c) => c.ownerId)];
}

/**
 * Returns the pet if `userId` can access it (as owner or accepted
 * collaborator), otherwise null. Use in place of the old
 * `prisma.pet.findFirst({ where: { id, userId } })` ownership check.
 */
export async function getAccessiblePet(userId: string, petId: string) {
  const ownerIds = await accessibleOwnerIds(userId);
  return prisma.pet.findFirst({
    where: { id: petId, userId: { in: ownerIds } },
  });
}
