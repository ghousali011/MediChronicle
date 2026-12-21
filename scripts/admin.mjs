import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { z } from "zod";
const email = z.email().parse(process.env.ADMIN_EMAIL?.trim()).toLowerCase();
const password = await hash(
  z.string().min(6).max(128).parse(process.env.ADMIN_PASSWORD),
  { memoryCost: 19456, timeCost: 2 },
);
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
try {
  await db.account.create({
    data: {
      name: "Administrator",
      email,
      password,
      admin: true,
      verified: true,
    },
  });
  console.log("Administrator created");
} catch {
  console.error(
    "Cannot create administrator. Check database and use an unused email.",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
