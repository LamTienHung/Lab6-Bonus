import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../src/generated/prisma/client';

// PGlite is the real PostgreSQL engine compiled to WebAssembly: the shipped migration, its foreign keys
// and its triggers all run for real, without Docker
export async function createTestPrisma(): Promise<PrismaClient> {
  const pg = new PGlite();
  await pg.exec(await readFile('prisma/migrations/0001_init/migration.sql', 'utf8'));
  return new PrismaClient({ adapter: new PrismaPGlite(pg) });
}

export async function grant(prisma: PrismaClient, uid: string, role: string): Promise<void> {
  await prisma.user.create({
    data: { id: uid, displayName: uid, roles: { create: { role: { connect: { name: role } } } } },
  });
}
