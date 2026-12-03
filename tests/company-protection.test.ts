import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, symlink } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  configureProtection, loadProtection, protectionStatus, runProtection, clearProtectionLock, safeLocalPath,
  protectionMessage, type ProtectionPolicy, type ProtectionDependencies,
} from '../scripts/company-protection.js';

const execute = promisify(execFile);
async function fixture() {
  const parent = resolve('.local/protection-tests'); await mkdir(parent, { recursive: true });
  const root = await mkdtemp(join(parent, 'case-'));
  const company = join(root, 'company'), binaries = join(root, 'bin');
  await mkdir(company); await mkdir(binaries);
  for (const f of ['certificate.pem', 'openssl.exe']) await writeFile(join(root, f), 'test-only');
  await writeFile(join(binaries, 'pg_dump.exe'), 'test-only');
  await writeFile(join(company, 'application.env'), 'DATABASE_URL=postgresql://test:secret@127.0.0.1:1/test\n');
  const policy = await configureProtection({ version: 1, companyDirectory: company, archiveDirectory: join(root, 'archives'),
    certificate: join(root, 'certificate.pem'), postgresBin: binaries, openssl: join(root, 'openssl.exe'),
    intervalMinutes: 15, staleMinutes: 40, timeoutMinutes: 1, locale: 'fr' });
  let now = Date.parse('2026-11-27T10:00:00Z'); const notifications: { message: string; recovered: boolean }[] = [];
  const deps: Partial<ProtectionDependencies> = { now: () => now,
    backup: async (_policy, file) => { await writeFile(file, 'HARNESS_ARCHIVE_NOT_REAL_ENCRYPTION', { flag: 'wx' }); },
    reconcile: async () => ({ inventory: 0, binTotals: 0, binLedger: 0 }),
    notify: async (message, recovered) => { notifications.push({ message, recovered }); return false; } };
  return { root, company, policy, deps, notifications, advance: (minutes: number) => { now += minutes * 60000; },
    cleanup: async () => { assert.ok(relative(parent, root).startsWith('case-')); await rm(root, { recursive: true }); } };
}

test('protection preserves the last good archive after failure, records redacted local alerts and recovery', async () => {
  const f = await fixture();
  try {
    assert.deepEqual((await protectionStatus(f.policy, f.deps)).issues, ['BACKUP_MISSING', 'RECONCILIATION_MISSING']);
    const good = await runProtection(f.policy, 'run', f.deps); assert.equal(good.healthy, true);
    const failed = await runProtection(f.policy, 'run', { ...f.deps, backup: async () => { throw Error('password=DO_NOT_LOG secret=DO_NOT_LOG'); } });
    assert.equal(failed.healthy, false); assert.ok(failed.issues.includes('BACKUP_FAILED'));
    assert.deepEqual(failed.lastSuccess, good.lastSuccess);
    const files = await readdir(join(f.company, 'protection'));
    for (const file of files) assert.doesNotMatch(await readFile(join(f.company, 'protection', file), 'utf8'), /DO_NOT_LOG/);
    assert.equal((await readdir(f.policy.archiveDirectory)).length, 1);
    const recovered = await runProtection(f.policy, 'run', f.deps); assert.equal(recovered.healthy, true);
    assert.equal(f.notifications.at(-1)?.recovered, true);
    assert.equal((await readdir(f.policy.archiveDirectory)).length, 2, 'prior archive is never deleted or overwritten');
  } finally { await f.cleanup(); }
});

test('watchdog exposes stale backup, mismatch and database outage without posting inventory writes', async () => {
  const f = await fixture();
  try {
    const initial = await runProtection(f.policy, 'run', f.deps); f.advance(41);
    const stale = await runProtection(f.policy, 'check', f.deps);
    assert.deepEqual(stale.issues, ['BACKUP_STALE']); assert.deepEqual(stale.lastSuccess, initial.lastSuccess);
    const mismatch = await runProtection(f.policy, 'check', { ...f.deps, reconcile: async () => ({ inventory: 1, binTotals: 1, binLedger: 0 }) });
    assert.ok(mismatch.issues.includes('LEDGER_MISMATCH'));
    assert.deepEqual(mismatch.reconciliation?.differences, { inventory: 1, binTotals: 1, binLedger: 0 });
    const outage = await runProtection(f.policy, 'check', { ...f.deps, reconcile: async () => { throw Error('connection with password=DO_NOT_LOG'); } });
    assert.ok(outage.issues.includes('RECONCILIATION_FAILED'));
    assert.equal((await readdir(f.policy.archiveDirectory)).length, 1, 'check never starts a backup');
    assert.doesNotMatch(await readFile(join(f.company, 'protection/events.ndjson'), 'utf8'), /password|DO_NOT_LOG/);
  } finally { await f.cleanup(); }
});

test('missing or modified archive cannot be reported healthy', async () => {
  const f = await fixture();
  try {
    const good = await runProtection(f.policy, 'run', f.deps);
    await writeFile(join(f.policy.archiveDirectory, good.lastSuccess!.file), 'damaged');
    assert.ok((await protectionStatus(f.policy, f.deps)).issues.includes('BACKUP_UNREADABLE'));
  } finally { await f.cleanup(); }
});

test('malformed private protection state never exposes parser contents through an error cause', async () => {
  const f = await fixture();
  try {
    await writeFile(join(f.company, 'protection/status.json'), '{"password":"DO_NOT_LOG_PRIVATE_STATE",invalid');
    await assert.rejects(protectionStatus(f.policy, f.deps), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'PRIVATE_STATE_UNREADABLE');
      assert.equal(error.cause, undefined, 'raw JSON parser errors can contain protected contents');
      assert.doesNotMatch(String(error.stack) + JSON.stringify(error), /DO_NOT_LOG_PRIVATE_STATE/);
      return true;
    });
  } finally { await f.cleanup(); }
});

test('scheduled backup policy pins a validated PowerShell executable without requiring an interactive PATH', async () => {
  const f = await fixture();
  try {
    const policyPath = join(f.company, 'protection/policy.json');
    const executable = join(f.root, 'pwsh.exe');
    await writeFile(executable, 'FIXTURE_BINARY_NOT_EXECUTED');
    await writeFile(policyPath, JSON.stringify({ ...f.policy, powershell: executable }));
    assert.equal((await loadProtection(f.company)).powershell, executable);
    await writeFile(policyPath, JSON.stringify({ ...f.policy, powershell: 'pwsh.exe' }));
    await assert.rejects(loadProtection(f.company), /LOCAL_PATH_REQUIRED/);
    await writeFile(policyPath, JSON.stringify({ ...f.policy, powershell: f.root }));
    await assert.rejects(loadProtection(f.company), /POWERSHELL_EXECUTABLE_REQUIRED/);
    await writeFile(policyPath, JSON.stringify(f.policy));
    assert.equal((await loadProtection(f.company)).powershell, undefined, 'existing policies remain readable');
  } finally { await f.cleanup(); }
});

test('overlapping backups are excluded and orphan locks require explicit, safe recovery', async () => {
  const f = await fixture();
  try {
    let release!: () => void; const paused = new Promise<void>(r => { release = r; });
    let started!: () => void; const entered = new Promise<void>(r => { started = r; });
    const first = runProtection(f.policy, 'run', { ...f.deps, backup: async (_p, file) => { started(); await paused; await writeFile(file, 'archive'); } });
    await entered;
    await assert.rejects(runProtection(f.policy, 'run', f.deps), /PROTECTION_LOCKED/);
    await assert.rejects(clearProtectionLock(f.policy, f.deps), /LIVE_OR_INVALID_LOCK/);
    release(); await first;
    await writeFile(join(f.company, 'protection/run.lock'), JSON.stringify({ pid: 99999999, at: '2020-01-01' }));
    const interrupted = await runProtection(f.policy, 'check', { ...f.deps, alive: () => false });
    assert.ok(interrupted.issues.includes('BACKUP_INTERRUPTED'));
    assert.match(await readFile(join(f.company,'protection/attention.json'),'utf8'), /BACKUP_INTERRUPTED/);
    await clearProtectionLock(f.policy, { ...f.deps, alive: () => false });
    assert.equal((await runProtection(f.policy, 'run', f.deps)).healthy, true);
  } finally { await f.cleanup(); }
});

test('paths reject network destinations, roots and junction redirection; locale warnings are complete', async () => {
  const f = await fixture();
  try {
    await assert.rejects(safeLocalPath('\\\\server\\share\\backup'));
    await assert.rejects(safeLocalPath('relative'));
    await assert.rejects(safeLocalPath(process.platform === 'win32' ? 'C:\\' : '/'));
    const link = join(f.root, 'redirect'); await symlink(f.company, link, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(safeLocalPath(join(link, 'application.env')), /LINK_PATH_FORBIDDEN/);
    const messages = ['ar', 'fr', 'en'].map(locale => protectionMessage(locale as ProtectionPolicy['locale'], ['BACKUP_FAILED', 'BACKUP_STALE', 'LEDGER_MISMATCH']));
    assert.equal(new Set(messages).size, 3); for (const message of messages) assert.doesNotMatch(message, /BACKUP_|LEDGER_/);
  } finally { await f.cleanup(); }
});

test('Windows schedule planning uses scoped tasks and contains no password; it registers nothing', { skip: process.platform !== 'win32' }, async () => {
  const f = await fixture();
  try {
    const result = await execute('pwsh', ['-NoProfile', '-File', resolve('scripts/company-protection.ps1'), '-Action', 'Plan', '-Directory', f.company], { windowsHide: true });
    const plan = JSON.parse(result.stdout);
    assert.equal(plan.scheduled, false); assert.equal(plan.logon, 'Interactive'); assert.equal(plan.tasks.length, 2);
    assert.deepEqual(plan.tasks.map((t: { verb: string }) => t.verb).sort(), ['check', 'run']);
    assert.doesNotMatch(result.stdout, /test:secret|secret@|--password(?:\s|=)|password\s*=/i);
    for (const task of plan.tasks) assert.match(task.name, /^AutoParts-(Backup|Check)-[A-F0-9]{16}$/);
  } finally { await f.cleanup(); }
});
