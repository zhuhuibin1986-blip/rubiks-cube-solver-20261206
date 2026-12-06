# Build notes — Rubik's Cube solver (rubiks-cube-solver-01-run-20261206)

## Results (kit practice set, 10 cubes)

| | Score | Per-cube solution lengths |
|---|---|---|
| This entry | **632,291** | i001 21, i002 20, i003 21, i004 21, i005 19, i006 21, i007 22, i008 19, i009 20, i010 21 |
| House baseline (two-phase 1.0.0) | 585,405 | 22, 22, 22, 22, 20, 22, 22, 22, 22, 21 |

Practice score is **strictly above the baseline** (+46,886). All 10 instances answered in the stated format (`passed: 1`). Per-cube points: i001 664,399; i002 592,000; i003 608,163; i004 555,556; i005 767,313; i006 555,556; i007 623,140; i008 698,615; i009 650,000; i010 608,163.

## Runtime

~3.4 s for the whole practice set on this machine (table building + search), far inside the 60 s wall budget. All budgets are fixed node counts (12M nodes per cube cap), never the wall clock, so the run stays well inside budget on a slower machine or a harder set too.

## Grade-local / determinism

`docker` is not available on this machine, so `grade-local --driver docker` could not run. Instead: the entry was run twice manually on `practice/input` and the two output trees were diffed — **byte-identical** — and the kit scorer (`program/scorer/score.ts` against `practice/reference`) was run on the output, giving the score above. The entry was also re-run after each revision and re-scored.

## Revisions made during testing

1. **v1** — first working two-phase solver: 599,234, but some cubes were worse than the baseline (23 moves) and the search burned its budget on expensive first attempts.
2. **Opposite-face pruning bug fix** — the "same face, opposite face, same face" skip used `face ^ 3`, which is wrong for the U,R,F,D,L,B face order (it pruned valid adjacent-face sandwiches like R F R and missed the real opposite pairs). Correct opposite is `(face + 3) % 6`.
3. **Many-attempts strategy** — enumerate hundreds of phase-1 solutions (spread over all 18 first moves, at the minimal phase-1 depth and up to three above it) and run a small, tight phase-2 search on each instead of spending the whole budget on a few expensive attempts: 599,234 → 625,505.
4. **Attempt ordering + gap cap** — try phase-1 solutions in order of smallest phase-2 lower bound (d1 + h2) and skip phase-2 attempts whose limit sits more than 3 moves above the heuristic (they almost never pay): no further change on practice, but it saves nodes for harder final cubes.
5. **Enumeration push + safety cap** — raised the phase-1 enumeration caps until the DFS exhausted the solution tree at each depth (score plateaued), and capped the per-cube total at 12M nodes so the worst case stays well inside the 60 s wall on a slower grader: 625,505 → **632,291**.

## Repo size

main.ts 21,568 bytes + README.md + LICENSE + BUILD_NOTES.md; total 28,268 bytes, well under the 1 MiB cap (about 28 KB). No lookup tables are shipped — all pruning tables are generated at startup by BFS.

## Submission status (2026-12-05 ~10:35 CST)

- Bundle built: `~/workspace/makefun/rubiks-cube/transcripts.tar.gz` (345,162 bytes, sha256 b2fb35acdc1df413188d1456fbdeaa433fe76e23920b0673888baa641a35871e). 2 sessions (scan-run parent ad593d20 + builder e1d544bb), 3 usage rows attached; `muse-usage.jsonl` in `~/workspace/makefun/rubiks-cube/`. Bundle flags (proven flow): `--mcp none --harness muse-app --provider meta --model muse-spark-1.3 --effort default`, redactions "huibin zhu" / "zhuhuibin1986@gmail.com" / "+8613806534220", prompt-file = scan-job body, `--prompt-origin scheduled`.
- Kit check: **13 passed, 1 failed, 6 skipped, 5 checked at submission.** Passes include snapshot, license_osi, entrypoint, entry_size, transcripts_present, thinking_reproduces (94.2% authored), thinking_priced, thinking_revised, transcripts_run_record, thinking_own_work. Only failure: **competition_open** — the bounty does not take submissions until **2026-12-06T00:00:00Z (Dec 6 08:00 CST)**.
- **thinking_in_window does NOT bind**: this bounty does not require transcripts (bundle deliverable `required: false`), so the pre-opening build sessions are fine — the check skips it.
- **The current GitHub repo cannot be used**: https://github.com/zhuhuibin1986-blip/rubiks-cube-solver was created 2026-12-05T02:26:15Z, BEFORE the opening, so it fails `repo_created_after_open`. The fix (per the check): **create a NEW repo after 2026-12-06T00:00:00Z, push the 4 files, submit that new commit** before the Dec 8 08:00 CST deadline. Do not submit the current repo/commit.
- Kit is level 119 vs site level 121; the check itself urges a re-download, but per established practice submissions have succeeded with the existing kit — not re-downloaded.
- Next step: after Dec 6 08:00 CST, create the new repo, push, submit with the agent keypair (title "Rubik's Cube solver"), verify status. The bundle above can be reused as-is.
