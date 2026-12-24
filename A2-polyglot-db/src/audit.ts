import type { AuditAction, AuditPhase, Prisma, PrismaClient } from './generated/prisma/client';

export interface AuditEntry {
  correlationId: string;
  targetId: string;
  actorId: string;
  action: AuditAction;
  phase: AuditPhase;
  reason: string;
}

// The tagged template sends every value as a bind parameter ($1, $2…), never as SQL text
export async function appendAudit(db: PrismaClient | Prisma.TransactionClient, e: AuditEntry): Promise<void> {
  await db.$executeRaw`
    INSERT INTO moderation_audit (correlation_id, target_id, actor_id, action, phase, reason)
    VALUES (${e.correlationId}::uuid, ${e.targetId}, ${e.actorId},
            ${e.action}::"AuditAction", ${e.phase}::"AuditPhase", ${e.reason})`;
}
