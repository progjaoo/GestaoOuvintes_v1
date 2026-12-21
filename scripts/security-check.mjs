import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const packageRoot = process.cwd();
const repositoryRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: packageRoot, encoding: 'utf8' }).trim();
const reportRoot = path.resolve(process.env.SECURITY_REPORT_DIR || path.join(packageRoot, 'security-reports'));
const packageJson = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
const lockfile = await readFile(path.join(packageRoot, 'package-lock.json'));
const exceptionsPath = path.join(repositoryRoot, '.security-audit-exceptions.json');
let exceptions;
try { exceptions = JSON.parse(await readFile(exceptionsPath, 'utf8')); }
catch { exceptions = null; }
const exceptionErrors = [];
if (!Array.isArray(exceptions)) exceptionErrors.push('exception_file_missing_or_must_be_array');
for (const item of Array.isArray(exceptions) ? exceptions : []) {
  const expires = typeof item?.expiresAt === 'string' ? Date.parse(item.expiresAt) : Number.NaN;
  const remainingDays = (expires - Date.now()) / 86_400_000;
  if (typeof item?.package !== 'string' || !item.package || typeof item?.advisoryId !== 'string' || !item.advisoryId ||
      !['high', 'critical'].includes(item?.severity) || typeof item?.owner !== 'string' || !item.owner.trim() ||
      typeof item?.reason !== 'string' || !item.reason.trim() ||
      !Number.isFinite(expires) || remainingDays <= 0 || remainingDays > 30) exceptionErrors.push('invalid_or_expired_exception');
}
const rules = [
  ['private_key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
  ['aws_access_key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['clerk_secret', /\bsk_(?:live|test)_[A-Za-z0-9]{24,}\b/g],
  ['clerk_webhook_secret', /\bwhsec_[A-Za-z0-9_-]{32,}\b/g],
  ['resend_api_key', /\bre_[A-Za-z0-9_-]{28,}\b/g],
  ['google_api_key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['database_url_credentials', /\bpostgres(?:ql)?:\/\/[^\s/:@]+:[^\s/@]+@/gi],
  ['bearer_jwt', /\bBearer\s+eyJ[A-Za-z0-9_.-]{40,}/g],
];
const allowedSource = /\.(?:c|m)?(?:js|ts|tsx|json|ya?ml)$/i;
const excludedSource = /(?:^|\/)(?:tests?|__tests__|docs?)(?:\/|$)|\.test\.[^.]+$|package-lock\.json$|account88-test-runner\.ts$/i;

async function secretMatches() {
  const tracked = execFileSync('git', ['-C', repositoryRoot, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const findings = [];
  for (const relative of tracked) {
    if (!allowedSource.test(relative) || excludedSource.test(relative)) continue;
    const contents = await readFile(path.join(repositoryRoot, relative), 'utf8').catch(() => '');
    for (const [rule, expression] of rules) {
      expression.lastIndex = 0;
      const matched = rule === 'database_url_credentials'
        ? [...contents.matchAll(expression)].some((match) => !match[0].includes('${'))
        : expression.test(contents);
      if (matched) findings.push({ file: relative, rule });
    }
  }
  return findings;
}

async function command(name, args, outputFile) {
  const result = spawnSync('npm', args, { cwd: packageRoot, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const stdout = result.stdout || '';
  const stderr = result.stderr || '';
  await writeFile(path.join(reportRoot, outputFile), stdout || stderr || '');
  if (result.error) return { ok: false, exitCode: result.status, reason: result.error.code || 'spawn_failed' };
  let report;
  try { report = JSON.parse(stdout); } catch { return { ok: false, exitCode: result.status, reason: 'invalid_json' }; }
  if (name.startsWith('audit')) {
    if (report.error || !report.metadata || typeof report.vulnerabilities !== 'object' || report.vulnerabilities === null) {
      return { ok: false, exitCode: result.status, reason: 'audit_unavailable_or_invalid_report' };
    }
    const vulnerabilities = report.metadata?.vulnerabilities ?? {};
    const entries = Object.entries(report.vulnerabilities ?? {});
    const blocked = [];
    const expired = [];
    for (const [packageName, vulnerability] of entries) {
      if (!['high', 'critical'].includes(vulnerability.severity)) continue;
      const advisoryIds = (vulnerability.via ?? []).filter((item) => typeof item === 'object' && item !== null && item.source !== undefined).map((item) => String(item.source));
      const exception = exceptions.find((item) => item.package === packageName && item.severity === vulnerability.severity && advisoryIds.includes(String(item.advisoryId)));
      if (!exception) { blocked.push({ packageName, severity: vulnerability.severity }); continue; }
      const expires = Date.parse(exception.expiresAt);
      const daysRemaining = (expires - Date.now()) / 86_400_000;
      if (!exception.owner || !exception.reason || !Number.isFinite(expires) || daysRemaining <= 0 || daysRemaining > 30) {
        expired.push({ packageName, advisoryId: String(exception.advisoryId) });
      }
    }
    return { ok: true, exitCode: result.status, severityCounts: vulnerabilities, blocked, invalidExceptions: expired };
  }
  const isCycloneDx = report.bomFormat === 'CycloneDX' && Array.isArray(report.components);
  return { ok: isCycloneDx, exitCode: result.status, components: report.components?.length ?? 0 };
}

await mkdir(reportRoot, { recursive: true });
const findings = await secretMatches();
const results = {};
results.auditAll = await command('audit-all', ['audit', '--json', '--audit-level=high'], 'audit-all.json');
results.auditRuntime = await command('audit-runtime', ['audit', '--json', '--audit-level=high', '--omit=dev'], 'audit-runtime.json');
results.sbomAll = await command('sbom-all', ['sbom', '--package-lock-only', '--sbom-format=cyclonedx'], 'sbom-all.cdx.json');
results.sbomRuntime = await command('sbom-runtime', ['sbom', '--package-lock-only', '--omit=dev', '--sbom-format=cyclonedx'], 'sbom-runtime.cdx.json');
const summary = {
  package: packageJson.name,
  lockfileSha256: createHash('sha256').update(lockfile).digest('hex'),
  generatedAt: new Date().toISOString(),
  secretScan: { passed: findings.length === 0, findings },
  exceptionPolicy: { passed: exceptionErrors.length === 0, errors: exceptionErrors },
  results,
};
await writeFile(path.join(reportRoot, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
process.stdout.write(JSON.stringify({ package: summary.package, reportRoot, secretFindings: findings.length, results }, null, 2) + '\n');
const blockedAudit = ['auditAll', 'auditRuntime'].some((key) => !results[key].ok || results[key].blocked?.length || results[key].invalidExceptions?.length);
const failedSbom = ['sbomAll', 'sbomRuntime'].some((key) => !results[key].ok);
if (findings.length || exceptionErrors.length || blockedAudit || failedSbom) process.exitCode = 1;
