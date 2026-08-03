import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const stages = ["NEW", "WARM", "HOT", "WON", "LOST", "DEAD"];
const currencies = ["USD", "EUR", "GBP", "AUD", "CAD", "INR", "SGD"];

const mockDeals = [
  { name: "Acme Corp Contract Renewal", amount: 120000, c: "USD" },
  { name: "Horizon Tech Security Deployment", amount: 25000, c: "EUR" },
  { name: "Apex Industries Analytics Suite", amount: 50000, c: "GBP" },
  { name: "Enterprise Subscription - ACME", amount: 120000, c: "USD" },
  { name: "Global Logistics API Integration", amount: 75000, c: "AUD" },
  { name: "Nimbus Cloud Migration", amount: 210000, c: "CAD" },
  { name: "CyberShield Audit 2026", amount: 45000, c: "INR" },
  { name: "FinTech Mobile App Beta", amount: 180000, c: "SGD" },
  { name: "Quantum Computing Consulting", amount: 95000, c: "USD" },
  { name: "Stellar eCommerce Redesign", amount: 35000, c: "EUR" },
  { name: "BioGen Lab Equipment Lease", amount: 62000, c: "GBP" },
  { name: "Nova AI Training Data Setup", amount: 110000, c: "USD" },
  { name: "Vortex Gaming Engine License", amount: 250000, c: "AUD" },
  { name: "EcoEnergy Smart Grid Pilot", amount: 190000, c: "CAD" },
  { name: "Alpha Robotics Maintenance", amount: 85000, c: "INR" },
  
  // New Unique Deals
  { name: "Zenith Marketing Automation", amount: 42000, c: "USD" },
  { name: "Pinnacle HR Software Rollout", amount: 135000, c: "EUR" },
  { name: "Vertex Supply Chain Optimization", amount: 280000, c: "GBP" },
  { name: "Equinox Data Center Expansion", amount: 550000, c: "USD" },
  { name: "Solstice Renewable Energy Partnership", amount: 320000, c: "AUD" },
  { name: "Meridian Financial Auditing", amount: 68000, c: "CAD" },
  { name: "OmniChannel Retail Point of Sale", amount: 155000, c: "INR" },
  { name: "Nexus Healthcare IoT Devices", amount: 410000, c: "SGD" },
  { name: "Luminous Brand Identity Refresh", amount: 22000, c: "USD" },
  { name: "AeroDynamics Wind Tunnel Testing", amount: 89000, c: "EUR" },
  { name: "Triton Maritime GPS Tracking", amount: 115000, c: "GBP" },
  { name: "Oasis Hospitality Management System", amount: 205000, c: "USD" },
  { name: "Vanguard Cybersecurity Training", amount: 54000, c: "AUD" },
  { name: "Catalyst Chemical Pipeline Monitoring", amount: 375000, c: "CAD" },
  { name: "Synergy Corporate Retreat Booking", amount: 18000, c: "INR" },
  { name: "Paramount Film Distribution Platform", amount: 290000, c: "SGD" },
  { name: "Infinity Telecommunications Upgrade", amount: 600000, c: "USD" },
  { name: "Radiant Solar Panel Installation", amount: 145000, c: "EUR" },
  { name: "Summit Mountain Gear e-Store", amount: 38000, c: "GBP" },
  { name: "Beacon Lighthouse Restoration Tech", amount: 72000, c: "USD" },
  { name: "Polaris Arctic Research Grant", amount: 125000, c: "AUD" },
  { name: "Orion Space Telescope Lenses", amount: 820000, c: "CAD" },
  { name: "Aegis Defense Systems Contract", amount: 1500000, c: "USD" },
  { name: "Velocity Formula 1 Simulator", amount: 480000, c: "EUR" },
  { name: "Harmony Music Streaming License", amount: 95000, c: "GBP" }
];

async function main() {
  const orgs = await prisma.organization.findMany();
  
  if (orgs.length === 0) {
    console.log("No organizations found in the database. Cannot seed deals.");
    return;
  }

  console.log(`Starting mock deal seeding for ${orgs.length} organizations...`);

  // Shuffle the stages to make it look realistic
  const shuffledDeals = mockDeals.sort(() => 0.5 - Math.random());

  let totalSeeded = 0;

  for (const org of orgs) {
    console.log(`Attaching deals to Organization: ${org.name || org.id}`);
    
    for (let i = 0; i < shuffledDeals.length; i++) {
      const stage = stages[i % stages.length] as any; // Perfect distribution
      const deal = shuffledDeals[i];

      await prisma.deal.create({
        data: {
          name: deal.name,
          amount: deal.amount,
          currency: deal.c,
          stage: stage,
          sourceSystem: "SEED",
          organizationId: org.id,
        },
      });
      totalSeeded++;
    }
  }

  console.log(`✅ Successfully seeded ${totalSeeded} brand new, unique mock deals across ${orgs.length} organizations!`);
}

main()
  .catch((e) => {
    console.error("❌ Seeding failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
