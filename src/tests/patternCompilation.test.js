import {
  MAX_GATE_LENGTH,
  analyzeRegex,
  createLiteralMatch,
} from "../base/matching/patternCompilation";

describe("pattern compilation", () => {
  test("detects only fully anchored flagless literal regexes", () => {
    expect(analyzeRegex(/^plain text$/).exactText).toBe("plain text");
    expect(analyzeRegex(/^punctuation: \[ok\]\.\s*$/).exactText).toBe(false);
    expect(analyzeRegex(/^escaped \. \$ \\ \x41 B$/).exactText).toBe(
      "escaped . $ \\ A B"
    );
    expect(analyzeRegex(/^$/).exactText).toBe("");
    expect(analyzeRegex(/^\bword boundary$/).exactText).toBe(false);
    expect(analyzeRegex(/^plain text$/g).exactText).toBe(false);
    expect(analyzeRegex(/plain text/).exactText).toBe(false);
    expect(analyzeRegex(/^one$|^two$/).exactText).toBe(false);
  });

  test("decodes hex, Unicode, astral, whitespace, and punctuation escapes", () => {
    expect(analyzeRegex(/^\x41bcdef/).prefix).toBe("Abcdef");
    expect(analyzeRegex(/^Abcdef/).prefix).toBe("Abcdef");
    expect(analyzeRegex(/^\u{1f600}bcdef/u).prefix).toBe("😀bcdef");
    expect(analyzeRegex(/^\tabcde/).prefix).toBe("\tabcde");
    expect(analyzeRegex(/^\.abcde/).prefix).toBe(".abcde");
    expect(analyzeRegex(new RegExp("^\\qabcdef")).prefix).toBe(false);
  });

  test("extracts and truncates safe anchored prefixes", () => {
    expect(analyzeRegex(/^abcdefgh (?<target>.+)$/).prefix).toBe("abcdefgh ");
    const long = analyzeRegex(
      /^abcdefghijklmnopqrstuvwxyz0123456789(?<target>.+)$/
    ).prefix;
    expect(Array.from(long)).toHaveLength(MAX_GATE_LENGTH);
    expect(analyzeRegex(/abcdefgh/).prefix).toBe(false);
    expect(analyzeRegex(/^abcdefgh$/i).prefix).toBe(false);
    expect(analyzeRegex(/^abcdefgh$/m).prefix).toBe(false);
    expect(analyzeRegex(/^\babcdefgh$/).prefix).toBe(false);
    expect(analyzeRegex(/^😀abcd/u).prefix).toBe("😀abcd");
  });

  test("rejects bypassing alternation but permits later grouped alternation", () => {
    expect(analyzeRegex(/^abcdef|uvwxyz$/).prefix).toBe(false);
    expect(analyzeRegex(/^abcdef|uvwxyz$/).substring).toBe(false);
    expect(analyzeRegex(/^abcdef(?:one|two)$/).prefix).toBe("abcdef");
  });

  test.each([
    [/^abcdefg?later$/, "abcdef"],
    [/^abcdefg*later$/, "abcdef"],
    [/^abcdefg+later$/, "abcdefg"],
    [/^abcdefg{0}later$/, "abcdef"],
    [/^abcdefg{0,3}later$/, "abcdef"],
    [/^abcdefg{1}later$/, "abcdefglater"],
    [/^abcdefg{2,4}later$/, "abcdefgg"],
  ])("handles prefix quantifiers in %s", (regex, expected) => {
    expect(analyzeRegex(regex).prefix).toBe(expected);
  });

  test("extracts only required top-level literal runs", () => {
    expect(
      analyzeRegex(/^(?<user>.+?) performs the required action now\.$/)
        .substring
    ).toBe(" performs the required action now.");
    expect(analyzeRegex(/^(?<user>.+?) short$/).substring).toBe(false);
    expect(analyzeRegex(/^(?<user>.+?) a\|required literal text$/).substring).toBe(
      " a|required literal text"
    );
    expect(
      analyzeRegex(/^(?<user>.+?) beforex? required literal after$/).substring
    ).toBe(" required literal after");
    expect(
      analyzeRegex(/^(?<user>.+?) beforex+ required literal after$/).substring
    ).toBe("x required literal after");
    expect(
      analyzeRegex(/^(?<user>\w+) swings (?:his|her) shield around$/).substring
    ).toBe(" shield around");
  });

  test.each([
    [/^(?<who>\w+) waves\. \k<who> grins widely$/, " grins widely"],
    [/^\p{Lu}{2} (?<user>\w+) slices cleanly$/u, " slices cleanly"],
    [/^(?<user>\w+)(?:ab){1000,10000} strikes$/, " strikes"],
    [/^(?<user>\w+)\cJ strikes you$/, " strikes you"],
  ])("never reads escape or quantifier syntax as literal text in %s", (regex, expected) => {
    expect(analyzeRegex(regex).substring).toBe(expected);
  });

  test("literal matches have native observable match-array shape", () => {
    const result = createLiteralMatch("exact");
    expect(Array.from(result)).toEqual(["exact"]);
    expect(result.index).toBe(0);
    expect(result.input).toBe("exact");
    expect(result.groups).toBeUndefined();
  });
});
