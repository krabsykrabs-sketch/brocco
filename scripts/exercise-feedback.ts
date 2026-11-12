/**
 * What athletes couldn't follow, most-reported first.
 *
 *   npx tsx scripts/exercise-feedback.ts
 *
 * `unclear` = someone tapped "picture isn't clear" on that exercise;
 * `missing` = a workout named an exercise with no figure. Both are a to-do
 * list for src/lib/exercise-figures/.
 */
import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

config({ quiet: true });

async function main() {
  const prisma = new PrismaClient();
  const rows = await prisma.exerciseFeedback.groupBy({
    by: ["kind", "name", "slug"],
    _sum: { count: true },
    _count: { userId: true },
    orderBy: { _sum: { count: "desc" } },
  });
  for (const kind of ["unclear", "missing"]) {
    console.log(`\n${kind.toUpperCase()}`);
    const list = rows.filter((r) => r.kind === kind);
    if (list.length === 0) console.log("  (none)");
    for (const r of list) console.log(`  ${String(r._sum.count ?? 0).padStart(4)}×  ${r.name}${r.slug ? `  [${r.slug}]` : ""}  (${r._count.userId} athlete${r._count.userId === 1 ? "" : "s"})`);
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
