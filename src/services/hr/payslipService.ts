import { prisma } from "../../lib/prisma";
import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { HrNotificationAdapter } from "../notification/adapters/hrNotification.adapter";
import { logger } from "../../shared/logger";


export async function generatePayslip(
  employeeId: string,
  month: number,
  year: number,
  organizationId?: string
) {
  console.log("Received employeeId:", employeeId);

  const employee = await prisma.employee.findFirst({
    where: {
      id: employeeId,
      ...(organizationId ? { organizationId } : {}),
    },
    include: {
      user: true,
    },
  });

  console.log("Employee from DB:", employee);

  if (!employee) {
    throw new Error("Employee not found");
  }

  const basicSalary = employee.salary;

  const hra = basicSalary * 0.4;
  const allowances = basicSalary * 0.15;
  const bonus = 5000;
  const deductions = basicSalary * 0.1;

  const netSalary =
    basicSalary +
    hra +
    allowances +
    bonus -
    deductions;

  const existingPayslip = await prisma.payslip.findFirst({
    where: {
      employeeId,
      month,
      year,
    },
  });

  if (existingPayslip) {
    throw new Error("Payslip already exists for this employee and month.");
  }

  console.log("1. employee found");

  const payslip = await prisma.payslip.create({
    data: {
      employeeId,
      month,
      year,
      basicSalary,
      hra,
      allowances,
      bonus,
      deductions,
      netSalary,
    },
  });

  console.log("2. payslip created:");
  const uploadDir = path.join(process.cwd(), "uploads", "payslips");

  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  console.log("3. upload path:", uploadDir);
  const pdfFileName = `${employee.id}_${month}_${year}.pdf`; 

  console.log("4. pdfFileName:", pdfFileName);
  const pdfPath = path.join(uploadDir, pdfFileName);

  const doc = new PDFDocument({
    size: "A4",
    margin: 50,
  });

  const stream = fs.createWriteStream(pdfPath);
  doc.pipe(stream);

  console.log("5. pdfPath:", pdfPath);
  console.log("6. pdf stream initialized");

  const formatCurrency = (value: number) =>
    value.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const monthName = new Date(year, month - 1).toLocaleString("en-US", {
    month: "long",
  });

  const generatedDate = new Date().toLocaleString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  // ================= HEADER =================

  doc
    .font("Helvetica-Bold")
    .fontSize(28)
    .text("ZYORIS TECHNOLOGIES", {
      align: "center",
    });

  doc
    .font("Helvetica")
    .fontSize(18)
    .text("EMPLOYEE SALARY PAYSLIP", {
      align: "center",
    });

  doc
    .font("Helvetica")
    .fontSize(10)
    .text(
      "Human Resource Management System | Confidential Payroll Document",
      {
        align: "center",
      }
    );

  doc.moveDown();

  doc
    .moveTo(50, doc.y)
    .lineTo(545, doc.y)
    .stroke();

  doc.moveDown();

  // ================= EMPLOYEE INFORMATION =================

  const startY = doc.y;

  doc.rect(50, startY, 495, 110).stroke();

  doc
    .font("Helvetica-Bold")
    .fontSize(14)
    .text("Employee Information", 60, startY + 10);

  // Shifted right column to 410/460 and reduced font to 11 to give long IDs ample room
  const leftX = 65;
  const valueLeft = 175; 
  const rightX = 410;
  const valueRight = 460;

  doc.font("Helvetica-Bold").fontSize(11);

  doc.text("Employee Name", leftX, startY + 40);
  doc.text("Employee ID", leftX, startY + 62);
  doc.text("Department", leftX, startY + 84);

  doc.text("Month", rightX, startY + 40);
  doc.text("Year", rightX, startY + 62);

  doc.font("Helvetica").fontSize(11);

  doc.text(employee.user.name, valueLeft, startY + 40);
  doc.text(employee.id, valueLeft, startY + 62);
  doc.text(employee.department, valueLeft, startY + 84);

  doc.text(monthName, valueRight, startY + 40);
  doc.text(String(year), valueRight, startY + 62);

  doc.y = startY + 130;

  // ================= SALARY TABLE =================

  doc.x = 50; 
  doc.moveDown();

  doc
    .font("Helvetica-Bold")
    .fontSize(14)
    .text("Salary Breakdown", 50, doc.y);

  doc.moveDown(0.5);

  const tableX = 50;
  const rowHeight = 22;
  const col1 = 330;
  const col2 = 165;

  // Removed "- " from Deductions so all numbers align cleanly under Amount (Rs.)
  const rows = [
    ["Component", "Amount (Rs.)"],
    ["Basic Salary", formatCurrency(basicSalary)],
    ["HRA", formatCurrency(hra)],
    ["Allowances", formatCurrency(allowances)],
    ["Bonus", formatCurrency(bonus)],
    ["Deductions", formatCurrency(deductions)],
  ];

  let tableY = doc.y;

  rows.forEach((row, index) => {
    doc.rect(tableX, tableY, col1, rowHeight).stroke();
    doc.rect(tableX + col1, tableY, col2, rowHeight).stroke();

    if (index !== 0) {
      doc.font("Helvetica");
    }

    doc
      .fontSize(index === 0 ? 12 : 11)
      .text(row[0], tableX + 10, tableY + 8);

    doc
      .text(row[1], tableX + col1, tableY + 8, 
        {
          width: col2,
          align: "center",
          continued: false,
        });

    tableY += rowHeight;
  });

  // ================= NET SALARY =================

  const netBoxY = tableY + 20;
  doc.y = netBoxY;
  doc.x = 50; 

  doc.rect(50, netBoxY, 495, 90).stroke();

  doc.font("Helvetica-Bold").fontSize(13);
  doc.text("Salary Summary", 60, netBoxY + 15);

  doc.font("Helvetica").fontSize(11);
  
  doc.text("Gross Earnings", 65, netBoxY + 40);
  doc.text(`Rs. ${formatCurrency(basicSalary + hra + allowances + bonus)}`, 350, netBoxY + 40);

  doc.text("Total Deductions", 65, netBoxY + 60);
  doc.text(`Rs. ${formatCurrency(deductions)}`, 350, netBoxY + 60);

  doc.font("Helvetica-Bold");
  doc.text("Net Salary", 65, netBoxY + 80);
  doc.text(`Rs. ${formatCurrency(netSalary)}`, 350, netBoxY + 80);

  doc.y = netBoxY + 110;

  // ================= FOOTER =================

  doc.x = 50; 
  doc.moveDown();

  doc
    .moveTo(50, doc.y)
    .lineTo(545, doc.y)
    .stroke();

  doc.moveDown();

  doc
    .font("Helvetica-Bold")
    .fontSize(13)
    .text("Document Details", 50, doc.y);

  doc.moveDown(0.5);

  doc
    .font("Helvetica")
    .fontSize(10);
    
  doc.text(`Generated On : ${generatedDate}`, 50, doc.y);
  doc.text(`Payslip ID   : ${payslip.id}`, 50, doc.y);
  doc.text(`Employee ID  : ${employee.id}`, 50, doc.y);

  doc.moveDown(1.5);

  // Signature Section

  const signY = doc.y;

  doc.text("Employee Signature", 60, signY);
  doc.text("Authorized Signatory", 340, signY);

  doc.moveDown(1);

  doc
    .moveTo(60, doc.y)
    .lineTo(220, doc.y)
    .stroke();

  doc
    .moveTo(330, doc.y)
    .lineTo(520, doc.y)
    .stroke();

  doc.moveDown(0.5);

  doc.x = 50; 

  doc
    .font("Helvetica-Oblique")
    .fontSize(10)
    .text(
      "This is a computer generated payslip and does not require a physical signature.",
      {
        align: "center",
      }
    );

  doc.moveDown(0.5);

  doc
    .font("Helvetica")
    .fontSize(10)
    .text(
      "© Zyoris HRMS | Confidential Payroll Document",
      {
        align: "center",
      }
    );

  doc.end();

  await new Promise<void>((resolve, reject) => {
    stream.on("finish", resolve);
    stream.on("error", reject);
  });

  await prisma.payslip.update({
    where: {
      id: payslip.id,
    },
    data: {
      pdfUrl: `/uploads/payslips/${pdfFileName}`,
    },
  });

  // Notify via HR adapter
  try {
    await HrNotificationAdapter.notifyPayslipGenerated({
      organizationId: employee.organizationId,
      payslipId: payslip.id,
      employeeId: employee.id,
      employeeUserId: employee.userId,
      month: payslip.month,
      year: payslip.year,
      netSalary: payslip.netSalary,
    });
  } catch (notifErr: any) {
    logger.error({ err: notifErr?.message, payslipId: payslip.id }, "Failed to dispatch payslip generated notification");
  }

  return {
    ...payslip,
    pdfUrl: `/uploads/payslips/${pdfFileName}`,
  };
}


export async function getAllPayslips(organizationId?: string) {
  return prisma.payslip.findMany({
    where: organizationId ? { employee: { organizationId } } : undefined,
    include: {
      employee: {
        include: {
          user: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

export async function getPayslipById(id: string, organizationId?: string) {
  const payslip = await prisma.payslip.findFirst({
    where: {
      id,
      ...(organizationId ? { employee: { organizationId } } : {}),
    },
    include: {
      employee: {
        include: {
          user: true,
        },
      },
    },
  });

  if (!payslip) {
    throw new Error("Payslip not found.");
  }

  return payslip;
}

export async function deletePayslip(id: string, organizationId?: string) {
  const payslip = await prisma.payslip.findFirst({
    where: {
      id,
      ...(organizationId ? { employee: { organizationId } } : {}),
    },
  });

  if (!payslip) {
    throw new Error("Payslip not found.");
  }

  if (payslip.pdfUrl) {
    const pdfPath = path.join(process.cwd(), payslip.pdfUrl);

    if (fs.existsSync(pdfPath)) {
      fs.unlinkSync(pdfPath);
    }
  }

  await prisma.payslip.delete({
    where: {
      id: payslip.id,
    },
  });

  return {
    message: "Payslip deleted successfully.",
  };
}

export async function getEmployeeSelfPayslips(userId: string, organizationId: string) {
  const employee = await prisma.employee.findFirst({
    where: {
      userId,
      organizationId,
    },
  });

  if (!employee) {
    throw new Error("Employee profile not found for this user.");
  }

  return prisma.payslip.findMany({
    where: {
      employeeId: employee.id,
      employee: {
        organizationId,
      },
    },
    orderBy: [
      { year: "desc" },
      { month: "desc" },
    ],
  });
}

export async function getEmployeeSelfPayslipById(
  payslipId: string,
  userId: string,
  organizationId: string
) {
  const employee = await prisma.employee.findFirst({
    where: {
      userId,
      organizationId,
    },
  });

  if (!employee) {
    throw new Error("Employee profile not found for this user.");
  }

  const payslip = await prisma.payslip.findFirst({
    where: {
      id: payslipId,
      employeeId: employee.id,
      employee: {
        organizationId,
      },
    },
  });

  if (!payslip) {
    throw new Error("Payslip not found.");
  }

  return payslip;
}
