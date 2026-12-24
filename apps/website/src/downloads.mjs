// One catalog for the page links, redirect allowlist and GitHub comparison.
export const siteOrigin = 'https://termove.nanmingtech.com';
export const repository = 'NanmingTech/Termove-Releases';
export const sourceRepository = 'https://github.com/NanmingTech/Termove';
export const tag = 'v0.5.0';
// Store certification is independent of GitHub releases. Update only after publication.
export const windowsStore = {
  version: '0.4.1',
  installer: 'https://get.microsoft.com/installer/download/9NNKQWKQX5Z7',
};
// Keep the full filenames so a release bump cannot reuse another build's digest.
export const windowsChecksums = {
  'Termove-win32-x64-0.5.0.exe': '23c7baf0ef045d2083d5e192a6f5f7d6f6d0e46a9de08a471e40c22208aff1b7',
  'Termove-win32-x64-0.5.0.msi': '99a3ff9dbcfe612d65976bbfcd4b9edfab8e4b833fe0bd7dc45a2a14215c1db1',
  'Termove-win32-x64-0.4.2.exe': 'fc245c19e374ea9dcd6f965318473e7ffd8629ed7e6b56b75523f928cf7d29cf',
  'Termove-win32-x64-0.4.2.msi': 'f70fc927ad3587190214d2164911741823b04be2b3800930d0fce90d480f15d5',
  'Termove-win32-x64-0.4.1.exe': 'c8abe61bc6cd6843d81d76692c85e912203608b151c5f19c63ffe76b36cab2a9',
  'Termove-win32-x64-0.4.1.msi': '7398d39195361687e3b54db1992c663a5426686136f48083d77168be7ced1c76',
};
// Keep versions that shipped the counters eligible when the recommended release changes.
const publishedVersions = new Set(['0.1.1', '0.2.0', '0.3.0', '0.4.0', '0.4.1', '0.4.2', tag.slice(1)]);
export const statisticsVersions = new Set(publishedVersions);
export const releases = `https://github.com/${repository}/releases`;
export const sourceArchive = `${releases}/download/${tag}/Termove-Android-source.tar.gz`;
export const desktopNotices = `${releases}/download/${tag}/Termove-desktop-notices.zip`;
const legacyTag = 'v0.14.17';
// Published assets are immutable. Future releases ship one APK.
const dualApkTags = new Set([legacyTag, 'v0.1.0', 'v0.1.1', 'v0.2.0', 'v0.3.0', 'v0.4.0', 'v0.4.1']);
const androidApk = 'Termove-Android-arm64.apk';

export function downloadGroups(release = tag) {
  const version = release.slice(1);
  const windows = [['x64 · EXE', `Termove-win32-x64-${version}.exe`]];
  const msi = `Termove-win32-x64-${version}.msi`;
  if (release === tag || windowsChecksums[msi]) windows.push(['x64 · MSI', msi]);
  return [
    ['android', [['androidApk', androidApk]]],
    ['macOS', [['Apple Silicon · DMG', `Termove-darwin-arm64-${version}.dmg`], ['Intel · DMG', `Termove-darwin-x64-${version}.dmg`]]],
    ['Windows', windows],
    ['Linux', [['x86_64 · AppImage', `termove-linux-x86_64-${version}.AppImage`], ['amd64 · DEB', `termove-linux-amd64-${version}.deb`]]],
  ];
}

export function downloadPath(domestic, language, filename, release = tag) {
  return `${domestic ? '/domestic' : ''}/download/${language}/${release}/${filename}`;
}

// v0.14.17 is immutable. Pages advertise stable routes while GitHub keeps the published filenames.
export function releaseFilename(name, release = tag) {
  if (name === androidApk && dualApkTags.has(release)) name = 'Termove-international-debug.apk';
  if (release !== legacyTag) return name;
  return name.replace(/^Termove-/, 'TermBay-').replace(/^termove-/, 'termbay-');
}

export const routes = new Map();
for (const release of new Set([...dualApkTags, ...Array.from(publishedVersions, version => 'v' + version)])) {
  for (const domestic of [false, true]) {
    const names = downloadGroups(release).flatMap(([, links]) => links.map(([, filename]) => filename));
    if (dualApkTags.has(release)) {
      names.push('Termove-domestic-debug.apk');
      if (!domestic) names.push('Termove-international-debug.apk');
    }
    for (const language of ['en', 'zh']) {
      for (const filename of names) {
        const asset = releaseFilename(filename, release);
        const route = {
          site: domestic ? 'termove-cn' : 'termove',
          destination: `${releases}/download/${release}/${asset}`,
        };
        routes.set(downloadPath(domestic, language, filename, release), route);
        if (release === legacyTag && filename !== androidApk) {
          routes.set(downloadPath(domestic, language, asset, release), route);
        }
      }
    }
  }
}
