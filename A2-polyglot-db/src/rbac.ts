import type { RequestHandler } from 'express';
import type { AuthUser } from './auth';
import type { PrismaClient } from './generated/prisma/client';

export const ROLES = ['member', 'moderator', 'admin'] as const;
export type RoleName = (typeof ROLES)[number];

// Mirrors the verified Firebase user into PostgreSQL, so foreign keys have something to point at
export async function ensureUser(prisma: PrismaClient, user: AuthUser): Promise<void> {
  await prisma.user.upsert({
    where: { id: user.uid },
    create: { id: user.uid, displayName: user.name, roles: { create: { role: { connect: { name: 'member' } } } } },
    update: { displayName: user.name },
  });
}

// Must run after requireAuth. Roles are read on every request, so a change applies immediately.
export function requireRole(prisma: PrismaClient, ...allowed: RoleName[]): RequestHandler {
  return async (_req, res, next) => {
    const uid = res.locals.user?.uid;
    const match =
      uid && (await prisma.userRole.findFirst({ where: { userId: uid, role: { name: { in: allowed } } } }));
    if (!match) {
      res.status(403).json({ error: `Requires role: ${allowed.join(' or ')}` });
      return;
    }
    next();
  };
}
