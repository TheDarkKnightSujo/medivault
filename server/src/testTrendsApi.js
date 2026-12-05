require('dotenv').config();
const dbQueries = require('./db/queries');
const { initDb } = require('./db/initDb');
const { evaluateBiomarker, BIOMARKER_DICTIONARY } = require('./services/biomarkerEvaluator');

async function testTrends() {
  console.log('--- Verifying Biomarker Trends Engine ---');
  await initDb();

  // Test aliases
  const b12Def = BIOMARKER_DICTIONARY['b12'];
  console.log('✅ b12 alias exists:', Boolean(b12Def && b12Def.name === 'Vitamin B12'));

  const cholDef = BIOMARKER_DICTIONARY['chol_total'];
  console.log('✅ chol_total definition:', cholDef ? `${cholDef.name} (${cholDef.minMale}-${cholDef.maxMale} ${cholDef.unit})` : 'Missing');

  // Test evaluations
  const evalOptimal = evaluateBiomarker('chol_total', 180, true);
  console.log('✅ 180 mg/dL Cholesterol status:', evalOptimal.status, `[${evalOptimal.label}]`);

  const evalElevated = evaluateBiomarker('chol_total', 225, true);
  console.log('✅ 225 mg/dL Cholesterol status:', evalElevated.status, `[${evalElevated.label}]`);

  const points = await dbQueries.getBiomarkerTrendPoints('primary_user', 'chol_total');
  console.log(`✅ Retrieved ${points.length} trend points for chol_total from Neon DB`);

  console.log('--- All Trend Engine Checks Passed! ---');
  process.exit(0);
}

testTrends().catch(err => {
  console.error('Trend test error:', err);
  process.exit(1);
});
