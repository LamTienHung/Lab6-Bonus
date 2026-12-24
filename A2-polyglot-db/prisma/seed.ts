import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { z } from 'zod';
import { PrismaClient } from '../src/generated/prisma/client';

// Creates the first admin; every later role change goes through the audited admin route
const env = z.object({ DATABASE_URL: z.string().min(1), ADMIN_UID: z.string().min(1) }).parse(process.env);
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });

const admin = await prisma.role.findUniqueOrThrow({ where: { name: 'admin' } });
await prisma.user.upsert({
  where: { id: env.ADMIN_UID },
  create: { id: env.ADMIN_UID, displayName: 'Admin' },
  update: {},
});
await prisma.userRole.upsert({
  where: { userId_roleId: { userId: env.ADMIN_UID, roleId: admin.id } },
  create: { userId: env.ADMIN_UID, roleId: admin.id },
  update: {},
});
await prisma.$disconnect();
console.log('Admin role granted.');
