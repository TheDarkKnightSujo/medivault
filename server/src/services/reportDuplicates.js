class ReportDuplicateError extends Error {
  constructor(matches) {
    super('A similar report is already in your vault.');
    this.matches = matches;
  }
}

function matchReportDuplicates(report, existing, exactReportIds = []) {
  const tests = new Set([
    ...Object.keys(report.measurements || {}),
    ...(report.measurementRecords || []).map(reading => reading.biomarkerId)
  ]);
  const day = Math.floor(report.dateCollectedEpochMs / 86400000);
  const lab = report.labName?.trim().toLowerCase();
  return existing.flatMap(previous => {
    const exact = exactReportIds.includes(previous.id);
    const sameDayAndLab = lab && Math.floor(previous.dateCollectedEpochMs / 86400000) === day
      && previous.labName?.trim().toLowerCase() === lab;
    const overlaps = sameDayAndLab && [
      ...Object.keys(previous.rawMeasurements || {}),
      ...(previous.measurementRecords || []).map(reading => reading.biomarkerId)
    ].some(id => tests.has(id));
    return exact || overlaps ? [{
      id: previous.id, title: previous.title, dateCollectedEpochMs: previous.dateCollectedEpochMs, exact
    }] : [];
  }).sort((a, b) => Number(b.exact) - Number(a.exact)).slice(0, 5);
}

module.exports = { ReportDuplicateError, matchReportDuplicates };
