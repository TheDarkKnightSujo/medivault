async function main() {
  const origin = URL.parse(process.env.MEDIVAULT_HEALTH_ORIGIN || '');
  if (!origin || origin.protocol !== 'https:' || origin.href !== origin.origin + '/') {
    console.error('Set MEDIVAULT_HEALTH_ORIGIN to the bare HTTPS API origin.');
    process.exitCode = 1;
    return;
  }

  try {
    const response = await fetch(new URL('/api/health', origin), {
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    });
    if (response.status !== 200) {
      console.error('MediVault health check returned HTTP ' + response.status + '.');
      process.exitCode = 1;
      return;
    }

    const health = await response.json();
    if (health?.success !== true || health.isDbAvailable !== true) {
      console.error('MediVault health check did not report a ready database.');
      process.exitCode = 1;
      return;
    }
    console.log('MediVault health check passed.');
  } catch {
    console.error('MediVault health check could not read the API response.');
    process.exitCode = 1;
  }
}

main();
