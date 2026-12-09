// Cutting text by character index without ever leaving half of a surrogate pair (an emoji or any character outside the BMP is
// two UTF-16 units; a lone half shows up as "�" in the chat). Pure helpers, shared by the chat text and the folded preview.
// Not handled on purpose (it would cost more than it is worth): a cut can still fall inside a ZWJ emoji sequence or between a
// base letter and its combining marks; each part stays valid text, only the picture may lose its last piece.

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/** The first `n` UTF-16 units of `s`, or one unit less when the cut would split a surrogate pair. Never longer than `n`. */
export const safeHead = (s: string, n: number): string => {
  if (n >= s.length) return s;
  if (n <= 0) return '';
  const end = isHigh(s.charCodeAt(n - 1)) && isLow(s.charCodeAt(n)) ? n - 1 : n;
  return s.slice(0, end);
};

/** The last `n` UTF-16 units of `s`, or one unit less when the cut would split a surrogate pair. Never longer than `n`. */
export const safeTail = (s: string, n: number): string => {
  if (n >= s.length) return s;
  if (n <= 0) return '';
  const start = s.length - n;
  return s.slice(isLow(s.charCodeAt(start)) && isHigh(s.charCodeAt(start - 1)) ? start + 1 : start);
};

// A half pair that was already in the input (broken text from somewhere else) becomes U+FFFD instead of travelling on.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const wellFormed = (s: string): string => s.replace(LONE_SURROGATE, '\uFFFD');
