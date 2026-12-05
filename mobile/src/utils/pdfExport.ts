import type { AppointmentPacketSnapshot, PacketReport } from '../types';
import { describeMeasurement, describeReferenceRange } from './measurementDisplay';
import { collectionDate, compareReports, comparisonLabRange, comparisonReading } from './reportComparison';

export interface PacketSections {
  readings: boolean;
  reportNotes: boolean;
  questions: string;
}

const escapeHtml = (value: string | number | null | undefined): string => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function renderReport(report: PacketReport, sections: PacketSections) {
  const { readings, reportNotes } = sections;
  const notes = reportNotes && report.notes ? `<p class="notes"><strong>Report notes</strong><br>${escapeHtml(report.notes)}</p>` : '';
  const rows = readings && report.measurements.map(measurement => `
    <tr>
      <th scope="row">${escapeHtml(measurement.biomarkerName)}</th>
      <td>${escapeHtml(describeMeasurement(measurement) || 'Unavailable')}</td>
      <td>${escapeHtml(describeReferenceRange(measurement) || 'Unavailable')}</td>
      <td>${escapeHtml(measurement.statusLabel)}</td>
    </tr>`).join('');
  return `
    <section class="report">
      ${(!rows || notes) ? `<h3>${escapeHtml(report.title)}</h3>
        <p class="context">${escapeHtml(report.labName)} &bull; ${escapeHtml(collectionDate(report))}</p>` : ''}
      ${notes}
      ${rows ? `<table aria-label="${escapeHtml(report.title)} readings">
        <thead>
          <tr><th class="source" colspan="4">${escapeHtml(report.title)} &bull;
            ${escapeHtml(report.labName)} &bull; ${escapeHtml(collectionDate(report))}</th></tr>
          <tr><th>Test</th><th>Reported result</th><th>Reference range</th><th>Lab range status</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>` : readings ? '<p class="context">No readings saved.</p>' : ''}
    </section>`;
}

function renderComparison(first: PacketReport, second: PacketReport) {
  const { earlier, later, rows, earlierLabel, laterLabel } = compareReports(first, second);
  return `
    <section class="report">
      <h3>${escapeHtml(earlier.title)} / ${escapeHtml(later.title)}</h3>
      <p class="context">${escapeHtml(earlier.labName)} &bull; ${escapeHtml(collectionDate(earlier))}
        | ${escapeHtml(later.labName)} &bull; ${escapeHtml(collectionDate(later))}</p>
      ${rows.length ? `<table class="comparison" aria-label="Report comparison">
        <thead><tr>
          <th>Test</th><th>${earlierLabel} &bull; ${escapeHtml(collectionDate(earlier))}
            <small>${escapeHtml(earlier.title)}</small></th>
          <th>${laterLabel} &bull; ${escapeHtml(collectionDate(later))}
            <small>${escapeHtml(later.title)}</small></th><th>Change</th>
        </tr></thead>
        <tbody>${rows.map(row => `
          <tr>
            <th scope="row">${escapeHtml(row.name)}</th>
            <td>${escapeHtml(comparisonReading(row.earlier))}${row.earlier ?
              `<small>${escapeHtml(comparisonLabRange(row.earlier))}</small>` : ''}</td>
            <td>${escapeHtml(comparisonReading(row.later))}${row.later ?
              `<small>${escapeHtml(comparisonLabRange(row.later))}</small>` : ''}</td>
            <td>${escapeHtml(row.change)}${row.rangeChange ? `<small>${escapeHtml(row.rangeChange)}</small>` : ''}</td>
          </tr>`).join('')}</tbody>
      </table>` : '<p class="context">No readings saved in these reports.</p>'}
    </section>`;
}

export function buildAppointmentPacketHtml(packet: AppointmentPacketSnapshot, sections: PacketSections): string {
  const { profile, reports, comparisons, vaultName } = packet;
  const selected = new Map(reports.map(report => [report.id, report]));
  const comparisonSections = comparisons.map(([first, second]) => {
    const a = selected.get(first);
    const b = selected.get(second);
    return a && b ? renderComparison(a, b) : '';
  }).join('');
  const reportSections = reports.filter(report => sections.readings || (sections.reportNotes && report.notes))
    .map(report => renderReport(report, sections)).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>MediVault Appointment Packet</title>
  <style>
    @page { margin: 15mm 14mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 10pt; line-height: 1.36;
      color: #111827; margin: 0; overflow-wrap: anywhere; }
    header { border-bottom: 2px solid #1e3a66; padding-bottom: 12px; margin-bottom: 18px; }
    h1 { font-size: 21pt; color: #1e3a66; margin: 0 0 4px; }
    h2 { font-size: 15pt; color: #1e3a66; border-bottom: 1px solid #c5cfdb; padding-bottom: 4px; margin: 20px 0 8px; }
    h3 { font-size: 11pt; margin: 12px 0 3px; }
    h2, h3, .context { break-after: avoid; page-break-after: avoid; }
    p { margin: 0 0 8px; orphans: 2; widows: 2; }
    .context { color: #475569; }
    .notes { white-space: pre-wrap; }
    .profile { display: block; margin: 0; }
    .report { margin-bottom: 15px; }
    .comparison small { font-weight: 400; }
    table { table-layout: fixed; width: 100%; border-collapse: collapse; margin: 5px 0 10px; font-size: 9pt; }
    thead { display: table-header-group; break-inside: avoid; }
    tbody tr { break-inside: avoid; page-break-inside: avoid; }
    th, td { border-bottom: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: top; }
    thead th { background: #edf2f8; border-top: 1px solid #c5cfdb; color: #1e3a66; }
    .source { color: #111827; background: #fff; font-size: 10pt; }
    tbody th { font-weight: 600; }
    small { display: block; color: #475569; font-size: 0.9em; margin-top: 2px; }
    @media print { thead th { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
    @media screen { body { margin: 24px auto; padding: 0 14px; max-width: 830px; } }
  </style>
</head>
<body>
  <header>
    <h1>Appointment packet</h1>
    <div>MediVault &bull; ${escapeHtml(vaultName)} &bull; ${escapeHtml(new Date().toLocaleDateString())}</div>
  </header>
  ${profile ? `
    <h2>Patient profile</h2>
    <p class="profile"><strong>Name</strong> ${escapeHtml(profile.name || 'Unavailable')}<br>
      <strong>Email</strong> ${escapeHtml(profile.email || 'Unavailable')}<br>
      <strong>Age / sex</strong> ${escapeHtml(profile.age || 'Unavailable')} / ${profile.isMale ? 'Male' : 'Female'}<br>
      <strong>Blood group</strong> ${escapeHtml(profile.bloodGroup || 'Unavailable')}<br>
      <strong>Height / weight</strong> ${profile.heightCm ? escapeHtml(profile.heightCm) + ' cm' : 'Unavailable'} /
        ${profile.weightKg ? escapeHtml(profile.weightKg) + ' kg' : 'Unavailable'}<br>
      <strong>Emergency contact</strong> ${escapeHtml(profile.emergencyContact || 'Unavailable')}
    </p>
    ${profile.medicalNotes ? `<p class="notes"><strong>Profile notes</strong><br>${escapeHtml(profile.medicalNotes)}</p>` : ''}` : ''}
  ${sections.questions.trim() ? `<h2>Questions and appointment notes</h2><p class="notes">${escapeHtml(sections.questions.trim())}</p>` : ''}
  ${comparisonSections ? `<h2>Report comparisons</h2><p class="context">Numerical changes use reviewed values in a common unit.</p>${comparisonSections}` : ''}
  ${reportSections ? `<h2>Selected lab reports</h2>${reportSections}` : ''}
</body>
</html>`;
}
