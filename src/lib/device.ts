// A short, human description of a browser ("Chrome on Android"), for sign-in emails and the devices list.
// Only this label is stored, never the full browser string.

export function deviceLabel(ua: string | null | undefined): string {
  const s = String(ua ?? '');
  if (!s) return 'Unknown device';
  const os =
    /iPhone/.test(s) ? 'iPhone' :
    /iPad/.test(s) ? 'iPad' :
    /Android/.test(s) ? 'Android' :
    /Windows/.test(s) ? 'Windows' :
    /Mac OS X|Macintosh/.test(s) ? 'Mac' :
    /CrOS/.test(s) ? 'Chromebook' :
    /Linux/.test(s) ? 'Linux' : '';
  const browser =
    /Edg(e|A|iOS)?\//.test(s) ? 'Edge' :
    /OPR\/|Opera/.test(s) ? 'Opera' :
    /SamsungBrowser\//.test(s) ? 'Samsung Internet' :
    /FxiOS\/|Firefox\//.test(s) ? 'Firefox' :
    /CriOS\/|Chrome\//.test(s) ? 'Chrome' :
    /Safari\//.test(s) ? 'Safari' :
    /curl\/|python|node|Go-http|axios|wget/i.test(s) ? 'a script' : '';
  if (browser && os) return `${browser} on ${os}`;
  return browser ? (browser === 'a script' ? 'A script or program' : browser) : os || 'Unknown device';
}
