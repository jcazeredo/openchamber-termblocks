// The folder the shell reports in the `OSC 133;D;<exit>;<cwd>` marker. A folder name may hold ANY byte but NUL, including a line break,
// ESC, CAN, `;` and `%`, and those would break the marker itself (the stream parser abandons an OSC at a line break, CR, CAN, SUB or an
// ESC that is not ST, so a raw cwd like "nl\ndir" would hide the D and the block would never close). So the hooks (service/shell/init.zsh
// and init.bash) percent-encode, in the cwd only:
//     the bytes 0x00-0x1F, 0x7F, '%' (0x25) and ';' (0x3B)   as   %XX   (two UPPER-case hex digits)
// Everything else, non-ASCII included, goes through as it is: a folder without those characters is reported exactly as before.
// The service decodes here. Only those sequences are decoded (a `%41` stays `%41`), so the round trip is exact for what the hooks
// produce, and a raw cwd from an older hook or a forged marker (no encoded characters in it) is accepted as it is.

import { wellFormed } from './text.ts';

export const CWD_MAX = 4096;

const NEEDS = /[\u0000-\u001f\u007f%;]/g;
/** What the hooks do, in TypeScript (the shells do it with printf; the tests check they agree). */
export const encodeCwd = (cwd: string): string => cwd.replace(NEEDS, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);

const ENCODED = /%(?:[01][0-9A-Fa-f]|7[Ff]|25|3[Bb])/g;
export const decodeCwd = (raw: string): string => (raw.indexOf('%') === -1 ? raw : raw.replace(ENCODED, (m) => String.fromCharCode(parseInt(m.slice(1), 16))));

/**
 * A cwd the service is willing to keep: a non-empty string with no NUL and at most CWD_MAX (PATH_MAX) UTF-16 units, well-formed (a lone half of a
 * surrogate pair becomes U+FFFD). Anything else, including a longer one, is null: the shell's previous folder stays (the block still closes).
 */
export const cleanCwd = (value: unknown): string | null => {
  if (typeof value !== 'string' || value === '' || value.length > CWD_MAX || value.includes('\u0000')) return null;
  return wellFormed(value);
};

/** From the marker's text (after `133;D;<exit>;`): decoded and checked, or null. */
export const parseReportedCwd = (raw: string): string | null => cleanCwd(decodeCwd(raw));
