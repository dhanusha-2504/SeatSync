require("dotenv").config();
const {
  prisma,
  verifyDatabaseConnection,
} = require("../src/config/database");

const SAMPLE_EVENTS = [
  {
    title: "Campus Spring Hackathon",
    description:
      "A beginner-friendly 24-hour student hackathon focused on campus sustainability, study tools, and community apps.",
    location: "Innovation Auditorium, Block B",
    eventDate: new Date("2027-03-15T09:00:00.000Z"),
    ticketPrice: "0.00",
    capacity: 150,
    remainingSeats: 150,
  },
  {
    title: "Open-Air Acoustic Night",
    description:
      "An evening of live unplugged performances by student bands and solo vocalists on the central lawn.",
    location: "Central Lawn Amphitheater",
    eventDate: new Date("2027-03-22T18:30:00.000Z"),
    ticketPrice: "8.00",
    capacity: 220,
    remainingSeats: 220,
  },
  {
    title: "AI & Career Readiness Workshop",
    description:
      "Hands-on workshop covering practical AI workflows, student portfolio projects, and internship interview prep.",
    location: "Seminar Hall 204, Main Building",
    eventDate: new Date("2027-03-29T14:00:00.000Z"),
    ticketPrice: "5.00",
    capacity: 90,
    remainingSeats: 90,
  },
  {
    title: "UI/UX Student Design Sprint",
    description:
      "Guided 4-hour studio covering wireframing, accessibility fundamentals, and rapid prototyping.",
    location: "Creative Studio Lab, 3rd Floor",
    eventDate: new Date("2027-04-05T10:30:00.000Z"),
    ticketPrice: "4.00",
    capacity: 60,
    remainingSeats: 60,
  },
  {
    title: "Campus Robotics & Maker Expo",
    description:
      "Live rover demos, Arduino builds, and interactive hardware booths created by student engineering teams.",
    location: "Engineering Atrium",
    eventDate: new Date("2027-04-12T11:00:00.000Z"),
    ticketPrice: "0.00",
    capacity: 180,
    remainingSeats: 180,
  },
];

async function seed() {
  const dbCheck = await verifyDatabaseConnection();
  if (!dbCheck.connected) {
    console.error(`Seed aborted: ${dbCheck.message}`);
    process.exitCode = 1;
    return;
  }

  let createdCount = 0;

  for (const eventData of SAMPLE_EVENTS) {
    const existing = await prisma.event.findFirst({
      where: {
        title: eventData.title,
        eventDate: eventData.eventDate,
      },
    });

    if (!existing) {
      await prisma.event.create({ data: eventData });
      createdCount += 1;
    }
  }

  console.log(
    `Seed complete. Added ${createdCount} new sample event(s) (${SAMPLE_EVENTS.length} total configured).`
  );
}

seed()
  .catch((error) => {
    console.error("Seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
