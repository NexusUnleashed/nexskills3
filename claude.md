# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Core Design Principles

This is an in development application, we are still in development. There are no existing users or legacy ties, we do not need to concern ourselves with backwards compatability. Our decisions should be free and pure driven only by the goal of the ideal architecture in keeping with our design principles.

The only valid decision criterion is the optimal end-state solution. Time, implementation effort, refactor cost, migration complexity, disruption, scope of rewrite, and transition risk are never reasons to weaken a recommendation. If the best solution requires replacing whole subsystems or restructuring every layer, recommend that directly.

Optimize every design decision for:

- Efficiency
- Performance
- Functionality
- Clarity
- Elegance
- Maintainability
- Separation of concerns
- Simplicity

## `regexLiterals.js` is shared with nexAction and eventStream

The regex literal analysis is copied into three packages, and the copies must stay identical:

| Package | Module | Tests |
| --- | --- | --- |
| nexAction (`nexaction3`) | `src/base/nexaction/regexLiterals.js` | `src/tests/regexLiterals.test.js` |
| nexSkills (`nexskills3`) | `src/base/matching/regexLiterals.js` | `src/tests/regexLiterals.test.js` |
| eventStream (`eventstream3`) | `src/base/regexLiterals.js` | `src/tests/regexLiterals.test.js` |

Any change to the module or its tests in one package must be made in all three in the same change, and each package's tests must pass. The modules are identical; the test files differ only in their import line. With the repositories cloned side by side, check from this repository's root:

```sh
diff --strip-trailing-cr src/base/matching/regexLiterals.js ../nexaction3/src/base/nexaction/regexLiterals.js
diff --strip-trailing-cr src/base/matching/regexLiterals.js ../eventstream3/src/base/regexLiterals.js
```

Every package relies on the module's rule: a filter built from its results may add work but must never skip a match. When the analysis cannot prove a literal, it reports none.
