/**
 * Escapes user-provided strings before passing them to `new RegExp(...)`
 * to prevent ReDoS and regex operator injection in search queries.
 */
export const escapeRegex = (value = '') =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
