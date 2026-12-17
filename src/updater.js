import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PRESERVED_TOP_LEVEL = new Set([
  '.env',
  'usage_stats.json',
  'watcher.log',
  'tray.log',
  'node_modules',
  'inbox',
  '.git',
]);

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

export async function checkForUpdates({ appDir, githubRepo, githubToken = '' }) {
  if (!githubRepo) {
    return { configured: false, message: 'No GitHub repository is configured in GITHUB_REPO.' };
  }

  const local = readLocalVersion(appDir);
  const headers = buildGithubHeaders(githubToken);
  const repoRes = await fetch(`https://api.github.com/repos/${githubRepo}`, { headers });

  if (!repoRes.ok) {
    const hint = repoRes.status === 404
      ? 'Repository not found or private (if private, configure GITHUB_TOKEN).'
      : `GitHub API error HTTP ${repoRes.status}`;
    throw new Error(hint);
  }

  const repoData = await repoRes.json();
  const branch = repoData.default_branch || 'main';

  const res = await fetch(`https://api.github.com/repos/${githubRepo}/commits/${branch}`, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API error HTTP ${res.status}`);
  }

  const data = await res.json();
  const remoteCommit = data.sha || '';
  const commitMessage = data.commit?.message?.split('\n')[0] || '';
  const commitDate = data.commit?.committer?.date || '';

  let remoteVersion = null;
  try {
    const pkgRes = await fetch(`https://api.github.com/repos/${githubRepo}/contents/package.json?ref=${branch}`, { headers });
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

function copyTreePreservingUserFiles(srcDir, dstDir, isRoot = true) {
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (isRoot && PRESERVED_TOP_LEVEL.has(entry.name)) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dstPath, { recursive: true });
      copyTreePreservingUserFiles(srcPath, dstPath, false);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

export async function applyUpdate({ appDir, githubRepo, githubToken = '', logger = null }) {
  const check = await checkForUpdates({ appDir, githubRepo, githubToken });
  if (!check.configured) {
    throw new Error(check.message);
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lecture-transcriber-update-'));
  const zipPath = path.join(tempDir, 'update.zip');
  const extractDir = path.join(tempDir, 'extracted');

  try {
    const branch = check.branch || 'main';
    logger?.info(`Downloading latest version from GitHub (${githubRepo}@${branch})...`);
    const res = await fetch(`https://api.github.com/repos/${githubRepo}/zipball/${branch}`, {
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
      await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
      ]);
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

    copyTreePreservingUserFiles(repoRoot, appDir, true);
    fs.writeFileSync(path.join(appDir, '.installed_commit'), check.remoteCommitFull, 'utf8');

    let ranNpmInstall = false;
    if (newPkg && newPkg !== oldPkg) {
      logger?.info('package.json changed — running npm install...');
      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      await execFileAsync(npmCmd, ['install'], { cwd: appDir });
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
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup failure
    }
  }
}
