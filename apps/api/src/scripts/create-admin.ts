/**
 * Creates (or promotes) an admin account.
 * Usage: node apps/api/dist/scripts/create-admin.js <email> <password>
 */
import * as argon2 from "argon2";
import { PrismaClient } from "@srp/db";

async function main() {
  const [email, password] = process.argv.slice(2);
  if (!email || !password || !/^\S+@\S+\.\S+$/.test(email)) throw new Error("Usage: create-admin.js <email> <password>");
  if (password.length < 10 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    throw new Error("Password needs at least 10 characters with upper case, lower case and a number.");
  }
  const prisma = new PrismaClient();
  try {
    const role = await prisma.role.findUniqueOrThrow({ where: { name: "ADMIN" } });
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 });
    const user = await prisma.user.upsert({
      where: { email: email.toLowerCase() },
      update: { passwordHash },
      create: { email: email.toLowerCase(), passwordHash, emailVerifiedAt: new Date(), preferredLanguage: "en" },
    });
    await prisma.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId: role.id } }, update: {}, create: { userId: user.id, roleId: role.id } });
    await prisma.adminProfile.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id } });
    console.log(`Admin ready: ${user.email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
