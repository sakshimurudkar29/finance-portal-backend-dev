import PDFDocument from "pdfkit";

export async function generateLeadSharePdf(
  payload: ReturnType<any>
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      margin: 40,
      size: "A4",
    });

    const chunks: Buffer[] = [];

    document.on("data", (chunk) =>
      chunks.push(chunk)
    );

    document.on("end", () =>
      resolve(Buffer.concat(chunks))
    );

    document.on("error", reject);

    document
      .fontSize(22)
      .text("Lead Details");

    document.moveDown();

    const lead = payload.lead;

    document.fontSize(12);

    document.text(`Name: ${lead.name ?? "-"}`);
    document.text(`Email: ${lead.email ?? "-"}`);
    document.text(`Phone: ${lead.phone ?? "-"}`);
    document.text(`Company: ${lead.company ?? "-"}`);
    document.text(`Status: ${lead.status}`);
    document.text(`Source: ${lead.source ?? "-"}`);
    document.text(`City: ${lead.city ?? "-"}`);
    document.text(`State: ${lead.state ?? "-"}`);
    document.text(`Country: ${lead.country ?? "-"}`);
    document.text(`Budget: ${lead.budget ?? "-"}`);

    document.moveDown();

    document
      .fontSize(16)
      .text("Assigned To");

    document.fontSize(12);

    document.text(
      payload.lead.assignedTo?.name ?? "-"
    );

    document.moveDown();

    document
      .fontSize(16)
      .text("Tags");

    payload.lead.tags.forEach((tag: any) => {
      document.text(`• ${tag.label}`);
    });

    document.moveDown();

    document
      .fontSize(16)
      .text("Notes");

    payload.notes.forEach((note: any) => {
      document.text(`• ${note.note}`);
    });

    document.moveDown();

    document
      .fontSize(16)
      .text("Activities");

    payload.activities.forEach(
      (activity: any) => {
        document.text(
          `${activity.type} - ${activity.message}`
        );
      }
    );

    document.moveDown();

    document
      .fontSize(16)
      .text("Deals");

    payload.deals.forEach((deal: any) => {
      document.text(
        `${deal.name} (${deal.stage})`
      );
    });

    document.end();
  });
}