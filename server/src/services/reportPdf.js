const PDFDocument = require('pdfkit');
const path = require('node:path');

const fontDirectory = path.join(path.dirname(require.resolve('@fontsource/noto-sans/package.json')), 'files');
const fonts = {
  regular: path.join(fontDirectory, 'noto-sans-latin-400-normal.woff'),
  bold: path.join(fontDirectory, 'noto-sans-latin-700-normal.woff')
};
const navy = '#132853';
const blue = '#234CA5';
const muted = '#465677';

function createReportPdf(report, measurements) {
  const document = new PDFDocument({ size: 'A4', margin: 48, info: { Title: report.title || 'Lab report', Author: 'MediVault' } });
  const chunks = [];
  const result = new Promise((resolve, reject) => {
    document.on('data', chunk => chunks.push(chunk));
    document.once('error', reject);
    document.once('end', () => resolve(Buffer.concat(chunks)));
  });

  try {
    document.registerFont('Regular', fonts.regular);
    document.registerFont('Bold', fonts.bold);
    document.font('Bold').fillColor(blue).fontSize(11).text('MediVault');
    document.moveDown(1);
    document.fontSize(23).fillColor(navy).text(report.title || 'Lab report');
    document.moveDown(0.35);
    const date = new Date(Number(report.dateCollectedEpochMs));
    const collected = Number.isFinite(date.getTime()) && Number(report.dateCollectedEpochMs) > 0
      ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(date) : null;
    document.font('Regular').fontSize(10).fillColor(muted)
      .text([report.labName, collected].filter(Boolean).join('  ·  ') || 'Collection details unavailable');
    document.moveDown(1.5);
    document.font('Bold').fontSize(14).fillColor(navy).text('Lab results');
    document.moveDown(0.5);

    if (!measurements.length) document.font('Regular').fontSize(11).fillColor(muted).text('No saved readings.');
    for (const row of measurements) {
      const reading = row.reportedValue != null
        ? [row.reportedValue, row.reportedUnit].filter(Boolean).join(' ')
        : row.value == null ? 'Unavailable' : String(row.value);
      const details = [row.referenceRangeText ? 'Lab range ' + row.referenceRangeText : null, row.statusLabel].filter(Boolean).join('  ·  ');
      const width = document.page.width - document.page.margins.left - document.page.margins.right;
      const title = row.biomarkerName + '  ·  ' + reading;
      const height = document.font('Bold').fontSize(11).heightOfString(title, { width })
        + document.font('Regular').fontSize(9).heightOfString(details, { width }) + 13;
      if (document.y + height > document.page.maxY()) document.addPage();
      document.font('Bold').fontSize(11).fillColor(navy).text(title, { width });
      if (details) document.font('Regular').fontSize(9).fillColor(muted).text(details, { width });
      document.moveDown(0.65);
      document.strokeColor('#DCE5F1').lineWidth(0.5)
        .moveTo(document.x, document.y).lineTo(document.x + width, document.y).stroke();
      document.moveDown(0.35);
    }
    if (report.notes) {
      if (document.y + 60 > document.page.maxY()) document.addPage();
      document.moveDown();
      document.font('Bold').fontSize(14).fillColor(navy).text('Report notes');
      document.moveDown(0.3);
      document.font('Regular').fontSize(10).fillColor(navy).text(report.notes);
    }
    document.end();
  } catch (error) {
    document.destroy(error);
  }
  return result;
}

module.exports = { createReportPdf };
