/**
 * Candidate index for one class or area.
 *
 * Exact-text entries resolve through a Map. Every entry with a literal gate (a
 * prefix or a required substring) is found by one Aho–Corasick scan of the
 * line over all gates in the index. Entries without a literal are always
 * evaluated. Candidates merge by `order`, so the first matching entry in
 * source order wins, exactly as if every entry were evaluated in turn.
 *
 * The scan only selects candidates. Each entry's own matcher still decides,
 * so the scan can add work but never accept or skip a line by itself.
 */

const EMPTY = Object.freeze([]);
const ASCII_LIMIT = 128;
const UNANCHORED = -1;

const addToMap = (map, key, entry) => {
  let entries = map.get(key);
  if (!entries) {
    entries = [];
    map.set(key, entries);
  }
  entries.push(entry);
};

const freezeMapLists = (map) => {
  for (const entries of map.values()) {
    Object.freeze(entries);
  }
};

const byOrder = (left, right) => left.order - right.order;

// Builds the trie and failure links over UTF-16 code units, then flattens them
// into typed arrays: sorted edges per state, a direct table for ASCII at the
// root, and each state's outputs including those inherited through failure
// links. A `Map` per state costs about twenty times the memory.
const buildAutomaton = (texts) => {
  const transitions = [new Map()];
  const outputs = [[]];

  for (let literal = 0; literal < texts.length; literal += 1) {
    const text = texts[literal];
    let state = 0;
    for (let position = 0; position < text.length; position += 1) {
      const code = text.charCodeAt(position);
      let target = transitions[state].get(code);
      if (target === undefined) {
        target = transitions.length;
        transitions.push(new Map());
        outputs.push([]);
        transitions[state].set(code, target);
      }
      state = target;
    }
    outputs[state].push(literal);
  }

  const stateCount = transitions.length;
  const fail = new Int32Array(stateCount);
  const queue = [...transitions[0].values()];
  for (let head = 0; head < queue.length; head += 1) {
    const state = queue[head];
    for (const [code, target] of transitions[state]) {
      queue.push(target);
      let fallback = fail[state];
      while (fallback !== 0 && !transitions[fallback].has(code)) {
        fallback = fail[fallback];
      }
      const next = transitions[fallback].get(code);
      fail[target] = next !== undefined && next !== target ? next : 0;
      if (outputs[fail[target]].length > 0) {
        outputs[target] = outputs[target].concat(outputs[fail[target]]);
      }
    }
  }

  const edgeStart = new Int32Array(stateCount + 1);
  let edgeCount = 0;
  for (let state = 1; state < stateCount; state += 1) {
    edgeStart[state] = edgeCount;
    edgeCount += transitions[state].size;
  }
  edgeStart[stateCount] = edgeCount;

  const edgeCode = new Uint16Array(edgeCount);
  const edgeTarget = new Int32Array(edgeCount);
  for (let state = 1; state < stateCount; state += 1) {
    const edges = [...transitions[state]].sort((left, right) => left[0] - right[0]);
    for (let edge = 0; edge < edges.length; edge += 1) {
      edgeCode[edgeStart[state] + edge] = edges[edge][0];
      edgeTarget[edgeStart[state] + edge] = edges[edge][1];
    }
  }

  const rootAscii = new Int32Array(ASCII_LIMIT);
  const rootOther = new Map();
  for (const [code, target] of transitions[0]) {
    if (code < ASCII_LIMIT) {
      rootAscii[code] = target;
    } else {
      rootOther.set(code, target);
    }
  }

  const outStart = new Int32Array(stateCount + 1);
  let outputCount = 0;
  for (let state = 0; state < stateCount; state += 1) {
    outStart[state] = outputCount;
    outputCount += outputs[state].length;
  }
  outStart[stateCount] = outputCount;

  const outLiteral = new Int32Array(outputCount);
  for (let state = 0; state < stateCount; state += 1) {
    outLiteral.set(outputs[state], outStart[state]);
  }

  return Object.freeze({
    stateCount,
    fail,
    edgeStart,
    edgeCode,
    edgeTarget,
    rootAscii,
    rootOther,
    outStart,
    outLiteral,
  });
};

const step = (automaton, initialState, code) => {
  let state = initialState;
  for (;;) {
    if (state === 0) {
      return code < ASCII_LIMIT
        ? automaton.rootAscii[code]
        : (automaton.rootOther.get(code) ?? 0);
    }

    const { edgeCode, edgeStart } = automaton;
    for (let edge = edgeStart[state], end = edgeStart[state + 1]; edge < end; edge += 1) {
      if (edgeCode[edge] === code) {
        return automaton.edgeTarget[edge];
      }
    }
    state = automaton.fail[state];
  }
};

class CandidateIndex {
  #exactByText;
  #exactIndexMode;
  #automaton;
  #literalEntries;
  #anchorEnd;
  #stamps;
  #generation = 0;

  constructor(exactByText, exactIndexMode, gated, ungated) {
    this.#exactByText = exactByText;
    this.#exactIndexMode = exactIndexMode;
    this.#automaton = buildAutomaton(gated.map((literal) => literal.text));
    this.#literalEntries = Object.freeze(gated.map((literal) => literal.entry));
    // A prefix gate counts only when its occurrence ends at this position,
    // which means it starts at offset 0.
    this.#anchorEnd = Int32Array.from(gated, (literal) =>
      literal.anchored ? literal.text.length - 1 : UNANCHORED
    );
    this.#stamps = new Uint32Array(gated.length);
    this.ungated = ungated;
    this.stateCount = this.#automaton.stateCount;
    Object.freeze(this);
  }

  exact(text) {
    const key =
      this.#exactIndexMode === "map" ? text : (text[0] ?? "");
    return this.#exactByText.get(key) ?? EMPTY;
  }

  // Returns the gated entries whose literal occurs in `text`, in source order.
  // Allocates only when there is a hit.
  gated(text) {
    const literalEntries = this.#literalEntries;
    if (literalEntries.length === 0 || text.length === 0) {
      return EMPTY;
    }

    this.#generation = (this.#generation + 1) >>> 0;
    if (this.#generation === 0) {
      this.#stamps.fill(0);
      this.#generation = 1;
    }

    const generation = this.#generation;
    const automaton = this.#automaton;
    const { outStart, outLiteral } = automaton;
    const anchorEnd = this.#anchorEnd;
    const stamps = this.#stamps;
    let hits = EMPTY;
    let state = 0;

    for (let position = 0; position < text.length; position += 1) {
      state = step(automaton, state, text.charCodeAt(position));
      for (let output = outStart[state], end = outStart[state + 1]; output < end; output += 1) {
        const literal = outLiteral[output];
        const anchor = anchorEnd[literal];
        if (
          (anchor !== UNANCHORED && anchor !== position) ||
          stamps[literal] === generation
        ) {
          continue;
        }
        stamps[literal] = generation;
        if (hits === EMPTY) {
          hits = [];
        }
        hits.push(literalEntries[literal]);
      }
    }

    if (hits.length > 1) {
      hits.sort(byOrder);
    }
    return hits;
  }
}

export const buildCandidateIndex = (entries, { exactIndexMode = "map" } = {}) => {
  if (exactIndexMode !== "map" && exactIndexMode !== "bucket") {
    throw new TypeError(`Unknown exact index mode: ${exactIndexMode}`);
  }
  const exactByText = new Map();
  const gated = [];
  const ungated = [];

  for (const entry of entries) {
    if (entry.exactText !== false) {
      const key =
        exactIndexMode === "map"
          ? entry.exactText
          : (entry.exactText[0] ?? "");
      addToMap(exactByText, key, entry);
    } else if (entry.gate) {
      gated.push({ text: entry.gate, anchored: true, entry });
    } else if (entry.sub) {
      gated.push({ text: entry.sub, anchored: false, entry });
    } else {
      ungated.push(entry);
    }
  }

  freezeMapLists(exactByText);
  Object.freeze(ungated);

  return new CandidateIndex(exactByText, exactIndexMode, gated, ungated);
};

export const findCandidateMatch = (index, text, evaluate) => {
  const exact = index.exact(text);
  const gated = index.gated(text);
  const ungated = index.ungated;

  let exactIdx = 0;
  let gatedIdx = 0;
  let ungatedIdx = 0;

  while (
    exactIdx < exact.length ||
    gatedIdx < gated.length ||
    ungatedIdx < ungated.length
  ) {
    const exactOrder =
      exactIdx < exact.length ? exact[exactIdx].order : Number.POSITIVE_INFINITY;
    const gatedOrder =
      gatedIdx < gated.length ? gated[gatedIdx].order : Number.POSITIVE_INFINITY;
    const ungatedOrder =
      ungatedIdx < ungated.length
        ? ungated[ungatedIdx].order
        : Number.POSITIVE_INFINITY;

    let entry;
    if (exactOrder <= gatedOrder && exactOrder <= ungatedOrder) {
      entry = exact[exactIdx];
      exactIdx += 1;
      if (entry.exactText !== text) {
        continue;
      }
    } else if (gatedOrder <= ungatedOrder) {
      entry = gated[gatedIdx];
      gatedIdx += 1;
    } else {
      entry = ungated[ungatedIdx];
      ungatedIdx += 1;
    }

    const result = evaluate(entry, text);
    if (result) {
      return result;
    }
  }

  return false;
};
