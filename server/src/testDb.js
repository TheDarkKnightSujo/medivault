const dbQueries = require('./db/queries');
const { initDb } = require('./db/initDb');

async function testDatabase() {
  console.log('--- Starting Neon DB Verification Test ---');

  const initialized = await initDb();
  console.log('Init DB Status:', initialized);

  if (!initialized) {
    console.log('Skipping queries because connection/DATABASE_URL is not configured for remote Neon instance.');
    process.exit(0);
  }

  // Test 1: Fetch Profile
  const profile = await dbQueries.getUserProfile('primary_user');
  console.log('1. User Profile:', profile ? profile.name : 'Not Found');

  // Test 2: Fetch Reports
  const reports = await dbQueries.getAllReports('primary_user');
  console.log('2. Reports Count:', reports.length);
  if (reports.length > 0) {
    console.log('   First Report Title:', reports[0].title);
    console.log('   Raw Measurements:', reports[0].rawMeasurements);
  }

  // Test 3: Create a test report
  const testReport = await dbQueries.createReport('primary_user', {
    title: 'Test Lipid & Vitamin Scan',
    labName: 'Diagnostic Center X',
    dateCollectedEpochMs: Date.now(),
    notes: 'Automated verification test report',
    measurements: {
      chol_total: 195.0,
      vitamin_d: 45.0
    }
  });
  console.log('3. Created Test Report ID:', testReport ? testReport.id : 'Failed');

  // Test 4: Fetch Trend for chol_total
  const trendPoints = await dbQueries.getBiomarkerTrendPoints('primary_user', 'chol_total');
  console.log('4. Cholesterol Trend Points Count:', trendPoints.length);

  // Test 5: Delete test report
  if (testReport) {
    const deleted = await dbQueries.deleteReport(testReport.id);
    console.log('5. Deleted Test Report Status:', deleted);
  }

  console.log('--- Neon DB Verification Completed Successfully! ---');
  process.exit(0);
}

testDatabase().catch(err => {
  console.error('Test Error:', err);
  process.exit(1);
});
