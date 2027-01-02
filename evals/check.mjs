// What an answer must and must not say, as patterns. "(?i)" at the start ignores case.
const pattern = (p) => (p.startsWith("(?i)") ? new RegExp(p.slice(4), "i") : new RegExp(p));

/** The reasons an answer fails its case; empty when it passes. */
export function problems({ must = [], mustNot = [] }, answer) {
  // Models write both ’ and '.
  const text = (answer ?? "").replace(/\u2019/g, "'");
  return [
    ...must.filter((p) => !pattern(p).test(text)).map((p) => `should say /${p}/`),
    ...mustNot.filter((p) => pattern(p).test(text)).map((p) => `must not say /${p}/`),
  ];
}
