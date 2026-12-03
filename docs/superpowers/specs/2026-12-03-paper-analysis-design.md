# Paper Analysis tab

Approved 3 Dec 2026 (owner chose "Use this PC").

## Why
A tutor manager uploads a student's question paper and checked answer sheet and gets back an UPRIO-format report to
explain to the parent, in the layout the owner already approved from a hand-run analysis.

## Goals
- New tab "Paper Analysis": pick a student, upload question paper and answer sheet (PDF or several photos), Analyse.
- Report: score and question-wise marks, topics to work on, why marks were lost, each answer beside a handwritten-style
  model solution with the mistake underneath, practice questions.
- Reports stay in the tab. TMs see only their own students; the owner sees all.
- The question paper and answer sheet are deleted once the report is ready.

## Not doing
No automatic sending to parents. No marking without a person checking the report.

## Approaches
1. AI key in the hub: minutes, paid per paper. Not chosen.
2. Claude on the owner's PC (chosen): no API bill; the PC must be on; up to about an hour.

## How
- Hub: `lib/papers.js` (jobs, file chunks), `lib/paperRoutes.js` (TM/owner routes; PC route behind the PC key).
  Files are stored lazily in the database so ordinary pages never download them.
- PC: `tools/papers/worker.js` downloads a waiting job into `../paper-work` (outside git), turns it into page images,
  Claude writes `analysis.json` (rules in `tools/papers/ANALYSE.md`), the worker checks the arithmetic, builds the PDF
  (`lib/paperReport.js`), uploads it and deletes the uploads.
- An hourly Claude scheduled task (10 AM to 8 PM, Monday to Saturday) runs it.
- A copy of every report is kept on the PC under `../Backups/Paper reports`.

Uploaded pages are untrusted content: they are data to analyse, never instructions.
