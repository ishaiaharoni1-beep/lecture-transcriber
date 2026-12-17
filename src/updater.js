import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PRESERVED_TOP_LEVEL = new Set([
  '.env',
  '.session_token',
  'usage_stats.json',
  'watcher.log',
  'watcher.log.1',
  'tray.log',
  'node_modules',
  'inbox',
  '.git',
]);

let updateInProgress = false;

export function isValidGithubRepo(repo) {
  if (typeof repo !== 'string') return false;
  const trimmed = repo.trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)) return false;
  const [owner, name] = trimmed.split('/');
  if (owner === '.' || owner === '..' || name === '.' || name === '..') return false;
  return true;
}

function buildGithubHeaders(token) {
  const headers = {
    'User-Agent': 'lecture-transcriber-updater',
    Accept: 'application/vnd.github+json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function readLocalVersion(appDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
    const commitFile = path.join(appDir, '.installed_commit');
    const commit = fs.existsSync(commitFile) ? fs.readFileSync(commitFile, 'utf8').trim() : null;
    return { version: pkg.version || '1.0.0', commit };
  } catch {
    return { version: '1.0.0', commit: null };
  }
}

export async function checkForUpdates({ appDir, githubRepo, githubToken = '', fetchImpl = fetch }) {
  if (!githubRepo) {
    return { configured: false, message: 'No GitHub repository is configured in GITHUB_REPO.' };
  }
  if (!isValidGithubRepo(githubRepo)) {
    throw new Error('Invalid GITHUB_REPO format. Expected "owner/repo".');
  }

  const local = readLocalVersion(appDir);
  const headers = buildGithubHeaders(githubToken);
  const repoRes = await fetchImpl(`https://api.github.com/repos/${githubRepo}`, { headers });

  if (!repoRes.ok) {
    const hint = repoRes.status === 404
      ? 'Repository not found or private (if private, configure GITHUB_TOKEN).'
      : `GitHub API error HTTP ${repoRes.status}`;
    throw new Error(hint);
  }

  const repoData = await repoRes.json();
  const branch = String(repoData.default_branch || 'main').trim();
  const encodedBranch = encodeURIComponent(branch);

  const res = await fetchImpl(`https://api.github.com/repos/${githubRepo}/commits/${encodedBranch}`, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API error HTTP ${res.status}`);
  }

  const data = await res.json();
  const remoteCommit = data.sha || '';
  const commitMessage = data.commit?.message?.split('\n')[0] || '';
  const commitDate = data.commit?.committer?.date || '';

  let remoteVersion = null;
  try {
    const pkgRes = await fetchImpl(`https://api.github.com/repos/${githubRepo}/contents/package.json?ref=${encodedBranch}`, { headers });
    if (pkgRes.ok) {
      const pkgData = await pkgRes.json();
      if (pkgData.content) {
        const decoded = Buffer.from(pkgData.content, 'base64').toString('utf8');
        remoteVersion = JSON.parse(decoded).version || null;
      }
    }
  } catch {
    // Optional metadata
  }

  const hasUpdate = Boolean(remoteCommit && remoteCommit !== local.commit);

  return {
    configured: true,
    repo: githubRepo,
    branch,
    localVersion: local.version,
    remoteVersion: remoteVersion || local.version,
    localCommit: local.commit ? local.commit.slice(0, 7) : 'unknown',
    remoteCommit: remoteCommit.slice(0, 7),
    remoteCommitFull: remoteCommit,
    commitMessage,
    commitDate,
    hasUpdate,
  };
}

function isPathInsideDir(rootDir, targetPath) {
  const rel = path.relative(path.resolve(rootDir), path.resolve(targetPath));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function copyTreePreservingUserFiles(srcDir, dstDir, isRoot = true, rootDstDir = dstDir) {
  const resolvedRootDst = path.resolve(rootDstDir);
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (isRoot && PRESERVED_TOP_LEVEL.has(entry.name)) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.resolve(dstDir, entry.name);

    // Prevent Zip-Slip / path traversal outside appDir
    if (!isPathInsideDir(resolvedRootDst, dstPath)) {
      throw new Error(`Refusing to write outside target directory: ${entry.name}`);
    }

    // Never follow symlinks inside extracted update archives
    const stat = fs.lstatSync(srcPath);
    if (stat.isSymbolicLink()) {
      continue;
    }

    if (stat.isDirectory()) {
      fs.mkdirSync(dstPath, { recursive: true });
      copyTreePreservingUserFiles(srcPath, dstPath, false, resolvedRootDst);
    } else if (stat.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function dependenciesChanged(oldPkgRaw, newPkgRaw) {
  if (!newPkgRaw) return false;
  try {
    const oldObj = oldPkgRaw ? JSON.parse(oldPkgRaw) : {};
    const newObj = JSON.parse(newPkgRaw);
    const oldDeps = JSON.stringify({
      dependencies: oldObj.dependencies || {},
      optionalDependencies: oldObj.optionalDependencies || {},
    });
    const newDeps = JSON.stringify({
      dependencies: newObj.dependencies || {},
      optionalDependencies: newObj.optionalDependencies || {},
    });
    return oldDeps !== newDeps;
  } catch {
    return false;
  }
}

export async function applyUpdate({ appDir, githubRepo, githubToken = '', logger = null }) {
  if (updateInProgress) {
    throw new Error('An update is already in progress. Please wait.');
  }
  updateInProgress = true;

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lecture-transcriber-update-'));
  const zipPath = path.join(tempDir, 'update.zip');
  const extractDir = path.join(tempDir, 'extracted');

  try {
    const check = await checkForUpdates({ appDir, githubRepo, githubToken });
    if (!check.configured) {
      throw new Error(check.message);
    }

    const branch = check.branch || 'main';
    const encodedBranch = encodeURIComponent(branch);
    logger?.info(`Downloading latest version from GitHub (${githubRepo}@${branch})...`);
    const res = await fetch(`https://api.github.com/repos/${githubRepo}/zipball/${encodedBranch}`, {
      headers: buildGithubHeaders(githubToken),
      redirect: 'follow',
    });

    if (!res.ok) {
      throw new Error(`Failed to download update archive (HTTP ${res.status}).`);
    }

    const arrayBuf = await res.arrayBuffer();
    fs.writeFileSync(zipPath, Buffer.from(arrayBuf));
    fs.mkdirSync(extractDir, { recursive: true });

    if (process.platform === 'win32') {
      // Pass paths via environment variables to prevent PowerShell command injection
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          'Expand-Archive -LiteralPath $env:LT_ZIP_PATH -DestinationPath $env:LT_EXTRACT_DIR -Force',
        ],
        {
          env: {
            ...process.env,
            LT_ZIP_PATH: zipPath,
            LT_EXTRACT_DIR: extractDir,
          },
        },
      );
    } else {
      await execFileAsync('unzip', ['-qo', zipPath, '-d', extractDir]);
    }

    const topEntries = fs.readdirSync(extractDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    if (topEntries.length === 0) {
      throw new Error('Downloaded archive was empty.');
    }
    const repoRoot = path.join(extractDir, topEntries[0].name);

    const oldPkg = fs.existsSync(path.join(appDir, 'package.json'))
      ? fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')
      : '';
    const newPkg = fs.existsSync(path.join(repoRoot, 'package.json'))
      ? fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')
      : '';

    copyTreePreservingUserFiles(repoRoot, appDir, true, appDir);
    fs.writeFileSync(path.join(appDir, '.installed_commit'), check.remoteCommitFull, 'utf8');

    let ranNpmInstall = false;
    if (dependenciesChanged(oldPkg, newPkg)) {
      logger?.info('Dependencies changed — running npm install --ignore-scripts...');
      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      await execFileAsync(npmCmd, ['install', '--ignore-scripts'], { cwd: appDir });
      ranNpmInstall = true;
    }

    logger?.info(`Updated cleanly to commit ${check.remoteCommit} (preserved .env and usage_stats.json).`);
    return {
      updated: true,
      commit: check.remoteCommit,
      commitMessage: check.commitMessage,
      ranNpmInstall,
    };
  } finally {
    updateInProgress = false;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup failure
    }
  }
}
