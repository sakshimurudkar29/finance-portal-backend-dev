import { prisma } from "../lib/prisma";
import { LeaveType } from "@prisma/client";

export async function seedHR() {
  const organizations = await prisma.organization.findMany({
    include: {
      users: true,
    },
  });

  for (const organization of organizations) {
    for (const user of organization.users) {
      let employee = await prisma.employee.findUnique({
        where: {
          userId: user.id,
        },
      });

      if (!employee) {
        employee = await prisma.employee.create({
          data: {
            organizationId: organization.id,
            userId: user.id,
            department: "Engineering",
            joinDate: new Date(),
            salary: 50000,
          },
        });

        console.log(`Employee created for ${user.email}`);
      }

      const attendance = await prisma.attendance.findFirst({
        where: {
          employeeId: employee.id,
        },
      });

      if (!attendance) {
        await prisma.attendance.create({
          data: {
            employeeId: employee.id,
            attendanceDate: new Date(),
            checkIn: new Date(),
            checkOut: new Date(),
          },
        });
      }

      const leave = await prisma.leaveRequest.findFirst({
        where: {
          employeeId: employee.id,
        },
      });

      if (!leave) {
        const startDate = new Date();
        const endDate = new Date();
        endDate.setDate(endDate.getDate() + 2);

        await prisma.leaveRequest.create({
          data: {
            employeeId: employee.id,
            startDate,
            endDate,
            reason: "Sample Leave",
            type: LeaveType.CASUAL,
          },
        });
      }
    }
  }

  console.log("HR sample data seeded successfully.");
}