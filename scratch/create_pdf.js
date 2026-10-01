const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const fs = require('fs');

async function createPdf() {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage();
  const { width, height } = page.getSize();
  page.drawText('John Doe, john@example.com, 123-456-7890\nJane Smith, jane@test.com, Apple Inc', {
    x: 50,
    y: height - 50,
    size: 15,
    color: rgb(0, 0, 0),
  });
  const pdfBytes = await pdfDoc.save();
  fs.writeFileSync('scratch/dummy.pdf', pdfBytes);
}
createPdf();
