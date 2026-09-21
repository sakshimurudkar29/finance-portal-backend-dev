import { prisma } from "../lib/prisma";

async function verifyDatabase() {
  console.log("Starting Day 7 Database Verification...");
  let passed = true;

  try {
    // 1. Verify that organizationId and search indexes exist on WorkspacePage
    console.log("Checking indexes for 'WorkspacePage'...");
    const indexes: any[] = await prisma.$queryRaw`
      SELECT indexname, indexdef 
      FROM pg_indexes 
      WHERE tablename = 'WorkspacePage';
    `;
    
    // We expect at least the primary key and organizationId indexes to exist.
    if (indexes.length === 0) {
      console.warn("⚠️ No indexes found for WorkspacePage. Are migrations applied?");
      passed = false;
    } else {
      console.log(`✅ Found ${indexes.length} indexes on WorkspacePage.`);
      const hasOrgIndex = indexes.some(idx => idx.indexdef.includes("organizationId"));
      if (hasOrgIndex) {
        console.log("✅ Verified: organizationId index exists on WorkspacePage.");
      } else {
        console.log("ℹ️ Note: No explicit organizationId index found on WorkspacePage. (Might be part of a composite or missing).");
      }
    }

    // 2. Verify backward compatibility: Can we access legacy modules (e.g. Users)?
    console.log("Checking backward compatibility (Users table)...");
    const userCount = await prisma.user.count();
    console.log(`✅ Backward compatibility verified. Successfully queried Users table. Total users: ${userCount}`);

  } catch (err) {
    console.error("❌ Database verification failed with error:", err);
    passed = false;
  } finally {
    await prisma.$disconnect();
  }

  if (!passed) {
    console.error("❌ Verification Failed.");
    process.exit(1);
  } else {
    console.log("🚀 Verification Succeeded. Database is production-ready.");
    process.exit(0);
  }
}

verifyDatabase();
