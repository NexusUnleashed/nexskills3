import { analyzeRegex as analyzeLiterals } from "./regexLiterals.js";

export const MIN_GATE_LENGTH = 5;
export const MAX_GATE_LENGTH = 30;
export const MIN_SUBSTRING_LENGTH = 8;

const characterLength = (value) => Array.from(value).length;

/**
 * Derive the literal text the candidate index uses for one regex.
 *
 * - `exactText`: the only line a flagless `^literal$` regex matches.
 * - `prefix`: text every match starts with, at least MIN_GATE_LENGTH code
 *   points and truncated to MAX_GATE_LENGTH.
 * - `substring`: when there is no prefix, one literal of at least
 *   MIN_SUBSTRING_LENGTH code points that every match contains.
 *
 * `regexLiterals.js` proves each result. A regex it cannot prove gets none and
 * is evaluated for every line.
 */
export const analyzeRegex = (regex) => {
  if (!(regex instanceof RegExp)) {
    throw new TypeError("Pattern analysis requires a RegExp");
  }

  const literals = analyzeLiterals(regex);
  const prefix =
    literals.prefix && characterLength(literals.prefix) >= MIN_GATE_LENGTH
      ? Array.from(literals.prefix).slice(0, MAX_GATE_LENGTH).join("")
      : false;
  const factor =
    !prefix && !literals.caseFolded && literals.factors?.length === 1
      ? literals.factors[0]
      : "";

  return Object.freeze({
    exactText: regex.flags === "" ? literals.exactText : false,
    prefix,
    substring:
      characterLength(factor) >= MIN_SUBSTRING_LENGTH ? factor : false,
  });
};

export const createLiteralMatch = (text) => {
  const match = [text];
  match.index = 0;
  match.input = text;
  match.groups = undefined;
  return match;
};
