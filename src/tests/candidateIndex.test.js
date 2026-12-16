import {
  buildCandidateIndex,
  findCandidateMatch,
} from "../base/matching/candidateIndex";

const entry = (order, options = {}) => ({
  order,
  exactText: false,
  gate: false,
  sub: false,
  ...options,
});

const visitAll = (index, text) => {
  const visited = [];
  findCandidateMatch(index, text, (candidate) => {
    visited.push(candidate.order);
    return false;
  });
  return visited;
};

describe("candidate index", () => {
  test("merges exact, gated, and ungated candidates by source order", () => {
    const entries = [
      entry(0, { gate: "shared" }),
      entry(1),
      entry(2, { exactText: "shared line" }),
      entry(3, { sub: "red lin" }),
    ];
    const visited = [];
    const result = findCandidateMatch(
      buildCandidateIndex(entries),
      "shared line",
      (candidate) => {
        visited.push(candidate.order);
        return candidate.order === 2 ? "hit" : false;
      }
    );
    expect(visited).toEqual([0, 1, 2]);
    expect(result).toBe("hit");
  });

  test("selects a prefix gate only at the start of the line", () => {
    const index = buildCandidateIndex([entry(0, { gate: "You slash" })]);
    expect(visitAll(index, "You slash Aria.")).toEqual([0]);
    expect(visitAll(index, "Aria sees You slash.")).toEqual([]);
  });

  test("selects a required substring anywhere, once per line", () => {
    const index = buildCandidateIndex([entry(0, { sub: " slashes you" })]);
    expect(visitAll(index, "Aria slashes you and slashes you again.")).toEqual([0]);
    expect(visitAll(index, "Aria slashes Bob.")).toEqual([]);
  });

  test("finds overlapping, nested, and shared literals", () => {
    const index = buildCandidateIndex([
      entry(0, { sub: "abcdef" }),
      entry(1, { sub: "bcd" }),
      entry(2, { sub: "abcdef" }),
      entry(3, { gate: "xabc" }),
      entry(4, { sub: "cdefg" }),
    ]);
    expect(visitAll(index, "xabcdefg")).toEqual([0, 1, 2, 3, 4]);
    expect(visitAll(index, "abcde")).toEqual([1]);
  });

  test("matches literals outside ASCII by UTF-16 code unit", () => {
    const index = buildCandidateIndex([
      entry(0, { sub: "Ἀθῆναι" }),
      entry(1, { gate: "😀 waves" }),
    ]);
    expect(visitAll(index, "To Ἀθῆναι we go")).toEqual([0]);
    expect(visitAll(index, "😀 waves at Ἀθῆναι")).toEqual([0, 1]);
  });

  test("returns the first match in source order", () => {
    const index = buildCandidateIndex([
      entry(0, { sub: "target" }),
      entry(1),
      entry(2, { gate: "a target" }),
    ]);
    const result = findCandidateMatch(index, "a target line", (candidate) =>
      candidate.order >= 1 ? candidate.order : false
    );
    expect(result).toBe(1);
  });

  test("handles empty text and empty indexes", () => {
    const index = buildCandidateIndex([entry(0), entry(1, { sub: "anything" })]);
    expect(findCandidateMatch(index, "", () => false)).toBe(false);
    expect(visitAll(index, "unbucketed")).toEqual([0]);
    expect(visitAll(buildCandidateIndex([]), "anything")).toEqual([]);
  });

  test("tolerates re-entrant evaluation of the same index", () => {
    const index = buildCandidateIndex([
      entry(0, { sub: "outer" }),
      entry(1, { sub: "inner" }),
    ]);
    const visited = [];
    findCandidateMatch(index, "outer inner", (candidate) => {
      visited.push(candidate.order);
      if (candidate.order === 0) {
        findCandidateMatch(index, "inner only", () => false);
      }
      return false;
    });
    expect(visited).toEqual([0, 1]);
  });

  test("the benchmark-only exact bucket preserves equality and order", () => {
    const visited = [];
    const index = buildCandidateIndex(
      [
        entry(0, { exactText: "alpha miss" }),
        entry(1, { exactText: "alpha hit" }),
      ],
      { exactIndexMode: "bucket" }
    );
    const result = findCandidateMatch(index, "alpha hit", (candidate) => {
      visited.push(candidate.order);
      return candidate.order;
    });
    expect(visited).toEqual([1]);
    expect(result).toBe(1);
  });
});
