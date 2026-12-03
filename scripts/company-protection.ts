import { appendFile, link, lstat, mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, parse, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify, parseEnv } from 'node:util';
import pg from 'pg';
import { z } from 'zod';

const execute = promisify(execFile);
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const rootDirectory = dirname(scriptDirectory);
const policySchema = z.object({
  version: z.literal(1), companyDirectory: z.string(), archiveDirectory: z.string(),
  certificate: z.string(), postgresBin: z.string(), openssl: z.string(),
  powershell: z.string().optional(),
  intervalMinutes: z.number().int().min(5).max(1440),
  staleMinutes: z.number().int().min(10).max(10080),
  timeoutMinutes: z.number().int().min(1).max(180),
  locale: z.enum(['ar', 'fr', 'en']),
}).strict().refine(p => p.staleMinutes > p.intervalMinutes);
export type ProtectionPolicy = z.infer<typeof policySchema>;
type Differences = { inventory: number; binTotals: number; binLedger: number };
type State = {
  version: 1;
  lastAttempt?: { at: string; finishedAt: string; outcome: 'SUCCEEDED' | 'FAILED' };
  lastSuccess?: { at: string; file: string; sha256: string; bytes: number };
  reconciliation?: { at: string; outcome: 'BALANCED' | 'MISMATCH' | 'FAILED'; differences?: Differences };
};
export type ProtectionStatus = {
  checkedAt: string; healthy: boolean; running: boolean; issues: string[]; message: string;
  lastAttempt?: State['lastAttempt']; lastSuccess?: State['lastSuccess']; reconciliation?: State['reconciliation'];
};
export type ProtectionDependencies = {
  now: () => number;
  backup: (policy: ProtectionPolicy, output: string) => Promise<void>;
  reconcile: (policy: ProtectionPolicy) => Promise<Differences>;
  notify: (message: string, recovered: boolean) => Promise<boolean>;
  alive: (pid: number) => boolean;
};

const words = {
  en: { healthy: 'Backup and stock checks are current.', attention: 'Protection needs attention.',
    BACKUP_MISSING: 'No successful backup.', BACKUP_FAILED: 'The latest backup failed.',
    BACKUP_STALE: 'The latest successful backup is overdue.', BACKUP_UNREADABLE: 'The saved backup is missing or damaged.',
    BACKUP_INTERRUPTED: 'A previous protection process stopped unexpectedly. Review the lock before retrying.',
    RECONCILIATION_MISSING: 'Stock reconciliation has not run.', RECONCILIATION_STALE: 'Stock reconciliation is overdue.',
    RECONCILIATION_FAILED: 'Stock reconciliation could not complete.', LEDGER_MISMATCH: 'Stock and ledger differ. Stop affected stock operations and investigate.' },
  fr: { healthy: 'La sauvegarde et les contrôles du stock sont à jour.', attention: 'La protection nécessite une intervention.',
    BACKUP_MISSING: 'Aucune sauvegarde réussie.', BACKUP_FAILED: 'La dernière sauvegarde a échoué.',
    BACKUP_STALE: 'La dernière sauvegarde réussie est trop ancienne.', BACKUP_UNREADABLE: 'La sauvegarde enregistrée est absente ou endommagée.',
    BACKUP_INTERRUPTED: 'Un processus de protection a été interrompu. Vérifiez le verrou avant de réessayer.',
    RECONCILIATION_MISSING: 'Le rapprochement du stock n’a pas été effectué.', RECONCILIATION_STALE: 'Le rapprochement du stock est en retard.',
    RECONCILIATION_FAILED: 'Le rapprochement du stock a échoué.', LEDGER_MISMATCH: 'Le stock diffère du registre. Arrêtez les opérations concernées et vérifiez la cause.' },
  ar: { healthy: 'النسخة الاحتياطية وفحوصات المخزون محيّنة.', attention: 'حماية البيانات تحتاج إلى تدخل.',
    BACKUP_MISSING: 'لا توجد نسخة احتياطية ناجحة.', BACKUP_FAILED: 'فشلت آخر محاولة للنسخ الاحتياطي.',
    BACKUP_STALE: 'تأخر إنشاء نسخة احتياطية جديدة.', BACKUP_UNREADABLE: 'النسخة الاحتياطية المسجلة مفقودة أو تالفة.',
    BACKUP_INTERRUPTED: 'توقفت عملية حماية سابقة بشكل غير متوقع. راجع ملف القفل قبل إعادة المحاولة.',
    RECONCILIATION_MISSING: 'لم تُنفذ مطابقة المخزون بعد.', RECONCILIATION_STALE: 'تأخرت مطابقة المخزون.',
    RECONCILIATION_FAILED: 'تعذر إتمام مطابقة المخزون.', LEDGER_MISMATCH: 'المخزون لا يطابق سجل الحركات. أوقف العمليات المعنية وراجع السبب.' },
} as const;
export function protectionMessage(locale: ProtectionPolicy['locale'], issues: string[]) {
  const dictionary = words[locale];
  return issues.length ? [dictionary.attention, ...issues.map(code => dictionary[code as keyof typeof dictionary] ?? code)].join(' ') : dictionary.healthy;
}

export async function safeLocalPath(input: string, allowMissing = false) {
  if (!isAbsolute(input) || /[\r\n\0"<>|]/.test(input) || /^[\\/]{2}/.test(input)) throw Error('LOCAL_PATH_REQUIRED');
  const full = resolve(input), root = parse(full).root;
  if (full === root || (process.platform === 'win32' && full.slice(2).includes(':'))) throw Error('LOCAL_PATH_REQUIRED');
  let current = root;
  for (const segment of relative(root, full).split(/[\\/]/)) {
    current = join(current, segment);
    try { if ((await lstat(current)).isSymbolicLink()) throw Error('LINK_PATH_FORBIDDEN'); }
    catch (error) { if (allowMissing && (error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
  }
  return full;
}
const inside = (parent: string, child: string) => { const r = relative(parent, child); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
const protectionDirectory = (policy: ProtectionPolicy) => join(policy.companyDirectory, 'protection');
const statePath = (policy: ProtectionPolicy) => join(protectionDirectory(policy), 'status.json');
const lockPath = (policy: ProtectionPolicy) => join(protectionDirectory(policy), 'run.lock');
async function json(file: string, fallback: unknown) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    // eslint-disable-next-line preserve-caught-error -- A parser cause can contain protected configuration contents.
    throw Error('PRIVATE_STATE_UNREADABLE');
  }
}
async function atomicJson(file: string, value: unknown) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    for (let attempt = 0; ; attempt++) {
      try { await rename(temporary, file); return; }
      catch (error) {
        // Windows indexers can briefly hold an existing status file without sharing delete access.
        const code = (error as NodeJS.ErrnoException).code ?? '';
        if (process.platform !== 'win32' || attempt >= 6 || !['EBUSY','EPERM','EACCES'].includes(code)) throw error;
        await delay(30 * 2 ** attempt);
      }
    }
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
async function sha256(file: string) { const hash = createHash('sha256'); for await (const part of createReadStream(file)) hash.update(part); return hash.digest('hex'); }
async function protectedDirectory(directory: string) {
  await mkdir(directory, { recursive: false, mode: 0o700 });
  if (process.platform === 'win32') {
    const { stdout } = await execute('whoami.exe', [], { windowsHide: true });
    await execute('icacls.exe', [directory, '/inheritance:r', '/grant:r', stdout.trim() + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'], { windowsHide: true });
  }
}
export async function configureProtection(input: ProtectionPolicy) {
  const policy = policySchema.parse(input);
  for (const key of ['companyDirectory', 'certificate', 'postgresBin', 'openssl'] as const) policy[key] = await safeLocalPath(policy[key]);
  if (policy.powershell) {
    policy.powershell = await safeLocalPath(policy.powershell);
    if (!(await lstat(policy.powershell)).isFile()) throw Error('POWERSHELL_EXECUTABLE_REQUIRED');
  }
  policy.archiveDirectory = await safeLocalPath(policy.archiveDirectory, true);
  if (inside(policy.companyDirectory, policy.archiveDirectory) || inside(policy.archiveDirectory, policy.companyDirectory)) throw Error('SEPARATE_ARCHIVE_DIRECTORY_REQUIRED');
  await safeLocalPath(join(policy.companyDirectory, 'application.env'));
  await safeLocalPath(join(policy.postgresBin, 'pg_dump.exe'));
  await protectedDirectory(policy.archiveDirectory);
  await protectedDirectory(protectionDirectory(policy));
  await writeFile(join(protectionDirectory(policy), 'policy.json'), JSON.stringify(policy, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return policy;
}
export async function loadProtection(companyDirectory: string) {
  const directory = await safeLocalPath(companyDirectory);
  const policy = policySchema.parse(await json(await safeLocalPath(join(directory, 'protection/policy.json')), null));
  if (resolve(policy.companyDirectory) !== directory) throw Error('WRONG_COMPANY_POLICY');
  for (const key of ['archiveDirectory', 'certificate', 'postgresBin', 'openssl'] as const) await safeLocalPath(policy[key]);
  if (policy.powershell) {
    await safeLocalPath(policy.powershell);
    if (!(await lstat(policy.powershell)).isFile()) throw Error('POWERSHELL_EXECUTABLE_REQUIRED');
  }
  await safeLocalPath(protectionDirectory(policy));
  return policy;
}
async function commandBackup(policy: ProtectionPolicy, output: string) {
  await execute(process.execPath, [join(scriptDirectory, 'company-recovery.mjs'), 'backup', policy.companyDirectory, policy.certificate, output], {
    cwd: rootDirectory, windowsHide: true, timeout: policy.timeoutMinutes * 60000, maxBuffer: 1024 * 1024,
    env: { ...process.env, PATH: policy.postgresBin + ';' + process.env.PATH, OPENSSL_BIN: policy.openssl,
      ...(policy.powershell ? { POWERSHELL_BIN: policy.powershell } : {}) },
  });
}
export async function reconcileProtection(policy: ProtectionPolicy): Promise<Differences> {
  const settings = parseEnv(await readFile(await safeLocalPath(join(policy.companyDirectory, 'application.env')), 'utf8'));
  if (!settings.DATABASE_URL) throw Error('LOCAL_DATABASE_REQUIRED');
  const url = new URL(settings.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1')
    throw Error('LOCAL_DATABASE_REQUIRED');
  const client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 10000, statement_timeout: 60000 });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows } = await client.query<Differences>(`
      WITH warehouse_ledger AS (
        SELECT product_id, warehouse_id, sum(on_hand_delta) AS on_hand, sum(reserved_delta) AS reserved,
               sum(quarantine_delta) AS quarantine, sum(damaged_delta) AS damaged
        FROM stock_movements GROUP BY product_id, warehouse_id
      ), shelf_totals AS (
        SELECT b.product_id,w.warehouse_id,sum(b.on_hand) AS on_hand,
               sum(b.quarantine) AS quarantine,sum(b.damaged) AS damaged
        FROM bin_balances b JOIN warehouse_bins w ON w.id=b.bin_id GROUP BY b.product_id,w.warehouse_id
      ), shelf_ledger AS (
        SELECT product_id,bin_id,sum(on_hand_delta) AS on_hand,sum(quarantine_delta) AS quarantine,
               sum(damaged_delta) AS damaged FROM bin_movements GROUP BY product_id,bin_id
      )
      SELECT (SELECT count(*)::integer FROM inventory_balances b FULL JOIN warehouse_ledger l USING(product_id,warehouse_id)
              WHERE (coalesce(b.on_hand,0),coalesce(b.reserved,0),coalesce(b.quarantine,0),coalesce(b.damaged,0))
                 <> (coalesce(l.on_hand,0),coalesce(l.reserved,0),coalesce(l.quarantine,0),coalesce(l.damaged,0))) AS inventory,
             (SELECT count(*)::integer FROM inventory_balances b FULL JOIN shelf_totals t USING(product_id,warehouse_id)
              WHERE (coalesce(b.on_hand,0),coalesce(b.quarantine,0),coalesce(b.damaged,0))
                 <> (coalesce(t.on_hand,0),coalesce(t.quarantine,0),coalesce(t.damaged,0))) AS "binTotals",
             (SELECT count(*)::integer FROM bin_balances b FULL JOIN shelf_ledger l USING(product_id,bin_id)
              WHERE (coalesce(b.on_hand,0),coalesce(b.quarantine,0),coalesce(b.damaged,0))
                 <> (coalesce(l.on_hand,0),coalesce(l.quarantine,0),coalesce(l.damaged,0))) AS "binLedger"`);
    await client.query('ROLLBACK');
    return rows[0];
  } finally { await client.end(); }
}
const defaults: ProtectionDependencies = {
  now: Date.now, backup: commandBackup, reconcile: reconcileProtection,
  alive: pid => { try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; } },
  notify: async (message, recovered) => {
    if (process.platform !== 'win32') return false;
    try { await execute('eventcreate.exe', ['/L', 'APPLICATION', '/SO', 'AutoPartsBusiness', '/T', recovered ? 'INFORMATION' : 'ERROR', '/ID', recovered ? '101' : '100', '/D', message], { windowsHide: true, timeout: 5000 }); return true; }
    catch { return false; }
  },
};
async function currentState(policy: ProtectionPolicy): Promise<State> { return json(statePath(policy), { version: 1 }); }
export async function protectionStatus(policy: ProtectionPolicy, supplied: Partial<ProtectionDependencies> = {}, ignoreOwnLock = false): Promise<ProtectionStatus> {
  const deps = { ...defaults, ...supplied }, state = await currentState(policy), now = deps.now(), issues: string[] = [];
  const lock = await json(lockPath(policy), null);
  const running = Boolean(lock && Number.isSafeInteger(lock.pid) && deps.alive(lock.pid));
  if (lock && !running && !ignoreOwnLock) issues.push('BACKUP_INTERRUPTED');
  if (state.lastAttempt?.outcome === 'FAILED') issues.push('BACKUP_FAILED');
  if (!state.lastSuccess) issues.push('BACKUP_MISSING');
  else {
    if (!Number.isFinite(Date.parse(state.lastSuccess.at)) || now - Date.parse(state.lastSuccess.at) > policy.staleMinutes * 60000) issues.push('BACKUP_STALE');
    try {
      if (!/^autoparts-[a-zA-Z0-9-]+\.cms$/.test(state.lastSuccess.file)) throw Error('INVALID_ARCHIVE');
      const file = await safeLocalPath(join(policy.archiveDirectory, state.lastSuccess.file));
      if (await sha256(file) !== state.lastSuccess.sha256) throw Error('ARCHIVE_CHANGED');
    } catch { issues.push('BACKUP_UNREADABLE'); }
  }
  if (!state.reconciliation) issues.push('RECONCILIATION_MISSING');
  else {
    if (!Number.isFinite(Date.parse(state.reconciliation.at)) || now - Date.parse(state.reconciliation.at) > policy.staleMinutes * 60000) issues.push('RECONCILIATION_STALE');
    if (state.reconciliation.outcome === 'MISMATCH') issues.push('LEDGER_MISMATCH');
    if (state.reconciliation.outcome === 'FAILED') issues.push('RECONCILIATION_FAILED');
  }
  return { checkedAt: new Date(now).toISOString(), healthy: issues.length === 0, running, issues,
    message: protectionMessage(policy.locale, issues), lastAttempt: state.lastAttempt, lastSuccess: state.lastSuccess, reconciliation: state.reconciliation };
}
async function publishStatus(directory: string, status: ProtectionStatus, deps: ProtectionDependencies) {
  const file = join(directory, 'notification.json'), previous = await json(file, null);
  await atomicJson(join(directory, 'attention.json'), status);
  const signature = status.issues.join('|');
  if (signature === previous?.signature && (!signature || deps.now() - Date.parse(previous.at) <= 3600000)) return;
  await appendFile(join(directory, 'events.ndjson'), JSON.stringify({ at: status.checkedAt, issues: status.issues, message: status.message }) + '\n', { mode: 0o600 });
  const eventLog = await deps.notify(status.message, status.healthy).catch(() => false);
  await atomicJson(file, { at: status.checkedAt, signature, eventLog });
}

export async function runProtection(policy: ProtectionPolicy, action: 'run' | 'check', supplied: Partial<ProtectionDependencies> = {}) {
  const deps = { ...defaults, ...supplied }, directory = protectionDirectory(policy);
  await safeLocalPath(directory); await safeLocalPath(policy.archiveDirectory);
  const deadline = Date.now() + 90000;
  const claim = join(directory, randomUUID() + '.claim');
  await writeFile(claim, JSON.stringify({ pid: process.pid, action, at: new Date(deps.now()).toISOString() }), {flag:'wx',mode:0o600});
  try {
    for (;;) {
      try { await link(claim, lockPath(policy)); break; }
      catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (action === 'check') {
        // A stopped backup cannot report its own failure. The independent watchdog still publishes the warning.
        const status = await protectionStatus(policy, deps);
        if (!status.healthy) await publishStatus(directory, status, deps);
        return status;
      }
      const other = await json(lockPath(policy), null);
      if (!other && Date.now() < deadline) continue;
      // eslint-disable-next-line preserve-caught-error -- Expected lock contention is a domain state; keep private filesystem errors redacted.
      if (other?.action !== 'check' || !deps.alive(other.pid) || Date.now() >= deadline) throw Error('PROTECTION_LOCKED');
      await delay(250);
      }
    }
  } finally { await unlink(claim); }
  try {
    const state = await currentState(policy);
    if (action === 'run') {
      const started = new Date(deps.now()).toISOString(), file = 'autoparts-' + started.replace(/[^0-9TZ]/g, '') + '-' + randomUUID() + '.cms';
      try {
        const output = join(policy.archiveDirectory, file); await deps.backup(policy, output);
        const info = await lstat(await safeLocalPath(output)); if (!info.isFile() || info.size === 0) throw Error('EMPTY_ARCHIVE');
        state.lastSuccess = { at: new Date(deps.now()).toISOString(), file, sha256: await sha256(output), bytes: info.size };
        state.lastAttempt = { at: started, finishedAt: new Date(deps.now()).toISOString(), outcome: 'SUCCEEDED' };
      } catch { state.lastAttempt = { at: started, finishedAt: new Date(deps.now()).toISOString(), outcome: 'FAILED' }; }
      await atomicJson(statePath(policy), state);
    }
    try {
      const differences = await deps.reconcile(policy);
      state.reconciliation = { at: new Date(deps.now()).toISOString(), outcome: Object.values(differences).every(n => n === 0) ? 'BALANCED' : 'MISMATCH', differences };
    } catch { state.reconciliation = { at: new Date(deps.now()).toISOString(), outcome: 'FAILED' }; }
    await atomicJson(statePath(policy), state);
    const status = { ...await protectionStatus(policy, deps, true), running: false };
    await publishStatus(directory, status, deps);
    return status;
  } finally { await unlink(lockPath(policy)); }
}
export async function clearProtectionLock(policy: ProtectionPolicy, supplied: Partial<ProtectionDependencies> = {}) {
  const deps = { ...defaults, ...supplied }, file = await safeLocalPath(lockPath(policy));
  // Only one recovery caller may inspect and clear a lock. A second caller must re-read
  // the PID after any new backup has acquired the original name.
  const guard = file + '.recovery';
  const handle = await open(guard, 'wx', 0o600);
  try {
    const lock = await json(file, null);
    if (!lock || !Number.isSafeInteger(lock.pid) || lock.pid <= 0 || deps.alive(lock.pid)) throw Error('LIVE_OR_INVALID_LOCK');
    await unlink(file);
  } finally { await handle.close(); await unlink(guard); }
}

async function main() {
  if (process.platform !== 'win32') throw Error('WINDOWS_REQUIRED');
  const [action, directory, ...args] = process.argv.slice(2);
  if (action === 'configure') {
    const [archiveDirectory, certificate, postgresBin, openssl, interval = '15', stale = '40', locale = 'fr', powershell] = args;
    await configureProtection({ version: 1, companyDirectory: directory, archiveDirectory, certificate, postgresBin, openssl, ...(powershell ? { powershell } : {}), intervalMinutes: Number(interval), staleMinutes: Number(stale), timeoutMinutes: 20, locale: locale as ProtectionPolicy['locale'] });
    console.log(JSON.stringify({ configured: true, scheduled: false })); return;
  }
  const policy = await loadProtection(directory);
  if (action === 'clear-lock') { await clearProtectionLock(policy); console.log(JSON.stringify({ lockCleared: true })); return; }
  if (!['run', 'check', 'status'].includes(action)) throw Error('UNKNOWN_ACTION');
  const status = action === 'status' ? await protectionStatus(policy) : await runProtection(policy, action as 'run' | 'check');
  console.log(JSON.stringify(status, null, 2)); process.exitCode = status.healthy ? 0 : 2;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => { console.error('PROTECTION_COMMAND_FAILED: Review the private protection status, paths and permissions. No credentials have been printed.'); process.exitCode = 3; });
}
