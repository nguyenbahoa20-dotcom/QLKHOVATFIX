import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const version = packageJson.version;
const sourceDirectory = path.join(root, 'release');
const packageDirectory = path.join(sourceDirectory, `TaxVault Pro v${version}`);
const notesPath = path.join(root, 'release-notes', `v${version}.md`);
const notes = await readFile(notesPath, 'utf8');

const files = [
  `TaxVault-Pro-Setup-${version}-x64.exe`,
  `TaxVault-Pro-Portable-${version}-x64.exe`,
  'taxvault-pro.ico',
  'taxvault-pro.svg',
];

await mkdir(packageDirectory, { recursive: true });
const hashes = [];
for (const file of files) {
  const sourcePath = file.endsWith('.ico')
    ? path.join(root, 'assets', file)
    : file.endsWith('.svg')
      ? path.join(root, 'public', file)
      : path.join(sourceDirectory, file);
  const destinationPath = path.join(packageDirectory, file);
  const content = await readFile(sourcePath);
  await copyFile(sourcePath, destinationPath);
  hashes.push(`${createHash('sha256').update(content).digest('hex').toUpperCase()}  ${file}`);
}

await writeFile(path.join(packageDirectory, 'PHIEN_BAN.txt'), `TaxVault Pro v${version}\n`, 'utf8');
await writeFile(path.join(packageDirectory, 'HUONG_DAN_CAI_DAT.txt'), [
  `TaxVault Pro v${version}`,
  '',
  `1. Cai dat: mo TaxVault-Pro-Setup-${version}-x64.exe.`,
  `2. Ban portable: mo TaxVault-Pro-Portable-${version}-x64.exe.`,
  '3. Lan dau mo app, tao tai khoan Admin.',
  '4. Cai de ban cu khong xoa du lieu kho hien co.',
  '5. Quet Gmail: chon Cong ty, nhap Ma so thue cong ty trong Cau hinh Cong ty, luu email Gmail va App Password roi bam Quet Hoa Don Moi.',
  '6. Gmail scan chi nhap hoa don XML co ma so thue ben mua/ban khop va co dong hang doc duoc; file PDF can tai len thu cong.',
  '7. Hoa don doc tu XML chua duoc xac minh tinh phap ly tren he thong CQT.',
  '',
  'Thu muc nay khong kem vat_database.db, tep .env hoac mat khau.',
].join('\n'), 'utf8');
await writeFile(path.join(packageDirectory, 'CAC_LOI_DA_SUA.md'), notes, 'utf8');
await writeFile(path.join(packageDirectory, 'SHA256SUMS.txt'), `${hashes.join('\n')}\n`, 'utf8');

const archivePath = path.join(sourceDirectory, `TaxVault-Pro-v${version}-Windows.zip`);
execFileSync('pwsh.exe', [
  '-NoProfile',
  '-NonInteractive',
  '-File',
  path.join(root, 'scripts', 'compress-windows-release.ps1'),
  '-SourceDirectory',
  packageDirectory,
  '-DestinationPath',
  archivePath,
], { stdio: 'inherit', windowsHide: true });

console.log(`Created customer folder: ${path.relative(root, packageDirectory)}`);
console.log(`Created customer archive: ${path.relative(root, archivePath)}`);

