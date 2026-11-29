// Builds extension zips into dist/.
//
//   node tools/package.js                  store upload (every upload after the first)
//   node tools/package.js path\to\key.pem  FIRST store upload only: adds the private key as
//                                          key.pem so the store keeps the extension ID the native
//                                          helper expects. Never publish that zip anywhere else.
//   node tools/package.js --unpacked       zip for people who install with "Load unpacked"
//                                          (published on the releases page)
//
// The store doesn't accept the manifest "key" field, so store zips drop it. The --unpacked zip
// keeps it: without it, "Load unpacked" assigns a random ID and the helper won't connect.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'extension');
const DIST = path.join(ROOT, 'dist');
const EXCLUDE = new Set([path.join(SRC, 'icons', 'src')]); // design sources, not needed at runtime

const unpacked = process.argv.includes('--unpacked');
const pem = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (pem && !fs.existsSync(pem)) {
  console.error(`Key file not found: ${pem}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
if (!unpacked) delete manifest.key;

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'rts-package-'));
fs.cpSync(SRC, stage, { recursive: true, filter: (p) => !EXCLUDE.has(p) });
fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
if (pem) fs.copyFileSync(pem, path.join(stage, 'key.pem'));

fs.mkdirSync(DIST, { recursive: true });
const name = unpacked
  ? 'recent-tabs-switcher-extension.zip' // fixed name: the website links to releases/latest/download/<name>
  : `recent-tabs-switcher-${manifest.version}${pem ? '-first-upload' : ''}.zip`;
const zip = path.join(DIST, name);
fs.rmSync(zip, { force: true });

// Windows' built-in bsdtar writes standard zips with forward-slash paths
// (PowerShell's Compress-Archive can write backslashes, which the store rejects).
const entries = fs.readdirSync(stage);
if (process.platform === 'win32') {
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, ...entries], { cwd: stage });
} else {
  execFileSync('zip', ['-r', '-q', zip, ...entries], { cwd: stage });
}
fs.rmSync(stage, { recursive: true, force: true });

console.log(`Wrote ${path.relative(ROOT, zip)} (${(fs.statSync(zip).size / 1024).toFixed(1)} KB)`);
if (pem) console.log('Contains your private key: upload it to the store once, then delete it.');
