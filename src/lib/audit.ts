import { prisma } from "./prisma";

export type AuditActionValue =
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "INVITE"
  | "REVOKE"
  | "ACCEPT";

export interface AuditInput {
  actorId: string;
  action: AuditActionValue;
  entityType: string;
  entityId?: string | null;
  petId?: string | null;
  summary: string;
}

/**
 * Records an audit entry (who did what, when). Intentionally never throws —
 * auditing must not break the request it is logging.
 */
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        petId: input.petId ?? null,
        summary: input.summary,
      },
    });
  } catch (err) {
    console.error("Failed to record audit log:", err);
  }
}
