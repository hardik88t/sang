// What this device is called when one person is here twice: "Chrome on Android".
const BROWSERS: [RegExp, string][] = [
  [/SangApp\//, 'Sang app'],
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];
const SYSTEMS: [RegExp, string][] = [
  [/Android/, 'Android'],
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/CrOS/, 'Chromebook'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'Mac'],
  [/Linux/, 'Linux'],
];
const find = (list: [RegExp, string][], agent: string) => list.find(([pattern]) => pattern.test(agent))?.[1];

export function deviceName(agent: string = navigator.userAgent): string {
  const browser = find(BROWSERS, agent) ?? 'A browser';
  const system = find(SYSTEMS, agent);
  return system ? `${browser} on ${system}` : browser;
}
