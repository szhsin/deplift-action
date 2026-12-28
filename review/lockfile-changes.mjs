// Lists the package versions that differ between two commits, for each lockfile.
// Usage: node lockfile-changes.mjs <base> <head>
import { execFileSync } from 'node:child_process';

const [base, head] = process.argv.slice(2);
const registry = 'https://registry.npmjs.org/';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1024 ** 3 });

// Returns { [lockfile]: packages }
const readLockfiles = (commit) =>
  Object.fromEntries(
    git('ls-tree', '-r', '-z', '--name-only', commit)
      .split('\0')
      .filter((file) => /(^|\/)package-lock\.json$/.test(file))
      .map((file) => [file, JSON.parse(git('show', `${commit}:${file}`)).packages])
  );

// `../node_modules/react` in a website or example lockfile is the root's copy. It has no source
// there because the root lockfile records it.
const isRootCopy = (path, { resolved }) => path.startsWith('../') && !resolved;

// The package's own download on the registry
const expectedSource = (path, { version }) => {
  const name = path.split('node_modules/').pop();
  return `${registry}${name}/-/${name.split('/').pop()}-${version}.tgz`;
};

const describe = (path, pkg) => {
  const { version, resolved, hasInstallScript, deprecated, link } = pkg;
  const isKnownSource = link || resolved === expectedSource(path, pkg) || isRootCopy(path, pkg);

  return [
    link ? `**local folder: ${resolved}**` : (version ?? '(no version)'),
    hasInstallScript && '**install script**',
    deprecated && '**deprecated**',
    !isKnownSource && `**source: ${resolved ?? 'unknown'}**`
  ]
    .filter(Boolean)
    .join(', ');
};

console.log(`Every package is its own download from ${registry} unless a source is shown.\n`);

const baseLockfiles = readLockfiles(base);
const headLockfiles = readLockfiles(head);

for (const file of Object.keys({ ...baseLockfiles, ...headLockfiles })) {
  const before = baseLockfiles[file] ?? {};
  const after = headLockfiles[file] ?? {};
  const lines = [];

  for (const path of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    // Entries outside node_modules are this repo's own packages.
    if (!path.includes('node_modules/')) continue;
    const old = before[path];
    const now = after[path];
    const name = `\`${path.replace(/^node_modules\//, '')}\``;

    if (!old) lines.push(`- added ${name}: ${describe(path, now)}`);
    else if (!now) lines.push(`- removed ${name}: ${old.version ?? old.resolved}`);
    else {
      const [from, to] = [describe(path, old), describe(path, now)];
      const isReplaced =
        old.version === now.version &&
        old.integrity &&
        old.integrity !== now.integrity &&
        !isRootCopy(path, now);

      if (from !== to) lines.push(`- ${name}: ${from} → ${to}`);
      if (isReplaced)
        lines.push(`- ${name}: ${now.version}, **same version but different contents**`);
    }
  }

  console.log(`## ${file}\n\n${lines.join('\n') || 'No changes.'}\n`);
}
