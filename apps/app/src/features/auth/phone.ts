/**
 * A Nigerian mobile number grouped as it is typed, like the placeholder: "0803 123 4567", or
 * "803 123 4567" without the 0. Anything else (a + or 234 at the start) is left as typed; the
 * server reads every form anyway.
 */
export function groupPhone(text: string): string {
  if (/^\s*(\+|234)/.test(text)) return text;
  const digits = text.replace(/\D/g, '');
  const sizes = digits.startsWith('0') ? [4, 3, 4] : [3, 3, 4];
  const parts: string[] = [];
  let at = 0;
  for (const size of sizes) {
    if (at >= digits.length) break;
    parts.push(digits.slice(at, at + size));
    at += size;
  }
  if (at < digits.length) parts.push(digits.slice(at));
  return parts.join(' ');
}
