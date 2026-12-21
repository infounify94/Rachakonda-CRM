const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
async function main() {
  const email = process.env.CRM_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email || process.env.CRM_AUTH_MODE !== "staff") throw Error("Check .env");
  const user = await prisma.user.findUnique({ where: { email } });
  if (user && (user.role !== "SUPER_ADMIN" || !user.isActive || !user.passwordHash))
    throw Error("Existing identity conflict. Check the dedicated CRM database.");
  if (!user) {
    const hash = Buffer.from(process.env.CRM_INITIAL_HASH_B64 || "", "base64").toString();
    if (!/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/.test(hash) || await prisma.user.count())
      throw Error("Bootstrap needs an empty staff directory and a fresh bcrypt password hash.");
    await prisma.user.create({ data: {
      email, name: "Rachakonda Admin", role: "SUPER_ADMIN", mustChangePassword: false,
      passwordHash: hash, identities: { create: { provider: "PASSWORD", providerUserId: email } },
    } });
  }
  // 1. Courses (FREE EAPCET · NEET · POLYCET + JEE/ECET)
  const courses = [
    { code: "EAPCET", name: "EAPCET / EAMCET Coaching", category: "Engineering & Agriculture" },
    { code: "NEET", name: "NEET UG Coaching", category: "Medical" },
    { code: "POLYCET", name: "POLYCET Coaching", category: "Polytechnic / Diploma" },
    { code: "JEE", name: "IIT-JEE (Main & Advanced)", category: "Engineering" },
    { code: "ECET", name: "ECET Lateral Entry Coaching", category: "Engineering" },
  ];

  for (const c of courses) {
    await prisma.course.upsert({
      where: { code: c.code },
      update: { name: c.name, category: c.category },
      create: c,
    });
  }

  // 2. Lead Sources
  const sources = [
    { code: "WEBSITE_ENQUIRY", name: "Website Enquiry Form", channel: "website" },
    { code: "CSV_IMPORT", name: "Admin CSV / Excel Import", channel: "import" },
    { code: "COUNSELLING_BOOKING", name: "Counselling Booking", channel: "website" },
    { code: "MOCK_TEST", name: "Mock Test Registration", channel: "website" },
    { code: "WALKIN_REFERRAL", name: "Walk-in / Referral", channel: "referral" },
  ];

  for (const s of sources) {
    await prisma.leadSource.upsert({
      where: { code: s.code },
      update: { name: s.name, channel: s.channel },
      create: s,
    });
  }

}
main().catch(err => { console.error(err.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
