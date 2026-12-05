const { formatReportMeasurements } = require('./measurementProvenance');

const MAX_PACKET_REPORTS = 100;
const MAX_PACKET_COMPARISONS = 10;

function validReportIds(ids, min, max) {
  return Array.isArray(ids) && ids.length >= min && ids.length <= max &&
    new Set(ids).size === ids.length &&
    ids.every(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id));
}

function validBoundary(value) {
  return value === null || (Number.isSafeInteger(value) && Math.abs(value) <= 8.64e15);
}

function parsePacketSelection(body) {
  const selection = body?.selection;
  if (selection?.kind === 'reports') {
    if (!validReportIds(selection.reportIds, 0, MAX_PACKET_REPORTS)) {
      throw new Error('Choose up to 100 distinct reports for the appointment packet.');
    }
  } else if (selection?.kind === 'dates') {
    const { fromEpochMs, beforeEpochMs } = selection;
    if (!validBoundary(fromEpochMs) || !validBoundary(beforeEpochMs) ||
      (fromEpochMs !== null && beforeEpochMs !== null && fromEpochMs >= beforeEpochMs)) {
      throw new Error('Choose a valid date range for the appointment packet.');
    }
  } else {
    throw new Error('Choose specific reports or a date range.');
  }
  const { comparisons = [], includeProfile = false } = body;
  if (!Array.isArray(comparisons) || comparisons.length > MAX_PACKET_COMPARISONS ||
    !comparisons.every(pair => validReportIds(pair, 2, 2)) ||
    new Set(comparisons.map(pair => JSON.stringify([...pair].sort()))).size !== comparisons.length) {
    throw new Error('Choose up to 10 distinct report comparisons.');
  }
  if (typeof includeProfile !== 'boolean') throw new Error('Invalid profile selection.');
  return { selection, comparisons, includeProfile };
}

function matchesSelection(report, selection) {
  if (selection.kind === 'reports') return selection.reportIds.includes(report.id);
  const date = report.dateCollectedEpochMs;
  return (selection.fromEpochMs === null || date >= selection.fromEpochMs) &&
    (selection.beforeEpochMs === null || date < selection.beforeEpochMs);
}

function presentReport(report, profile) {
  const { measurements } = formatReportMeasurements(
    report.id, report.rawMeasurements, profile?.isMale ?? true, report.measurementRecords
  );
  return {
    id: report.id, title: report.title, labName: report.labName,
    dateCollectedEpochMs: report.dateCollectedEpochMs, notes: report.notes || '', measurements
  };
}

function presentPacketProfile(profile) {
  if (!profile) return null;
  const { name, email, age, isMale, bloodGroup, heightCm, weightKg, emergencyContact, medicalNotes } = profile;
  return { name, email, age, isMale, bloodGroup, heightCm, weightKg, emergencyContact, medicalNotes };
}

module.exports = {
  MAX_PACKET_REPORTS, validReportIds, parsePacketSelection, matchesSelection, presentReport, presentPacketProfile
};
