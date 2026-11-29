# EPPP study guide

Served at `doctorstevie.com/eppp/`. Plain HTML, CSS and ES modules; no build step.

## Layout

| Path | What it is |
|---|---|
| `index.html`, `app.css` | Page shell and styles (palette and type match the main site) |
| `js/config.js` | Google client ID, allow-list, exam defaults, unlock thresholds |
| `js/auth.js` | Sign-in gate |
| `js/store.js` | Progress storage (currently this browser; one interface so a database can replace it) |
| `js/content.js` | Loads the content bank and builds lookups |
| `js/srs.js` | Spaced-repetition scheduling |
| `js/mastery.js` | Mastery, coverage, streaks, weak spots, derived from the answer log |
| `js/session.js` | Builds study queues (due reviews, new material, weak spots) |
| `js/exam.js` | Builds and scores weekly, section and full mock exams |
| `js/plan.js` | Week-by-week plan to exam day, recomputed from live progress |
| `js/renderers.js` | One renderer per question type, plus the explanation panel |
| `js/views/` | Screens: Today, Study, Drill, Exams, Progress, Library, Plan, Settings |
| `data/` | `domains.json` (EPPP blueprint weights), `manifest.json`, chapter files |
| `db/schema.sql` | Database schema for content, reference documents and progress |
| `tools/eppp_convert.py` | Converts a folder of source material (PDF, scans, Word, Excel, audio) to Markdown on your own computer |

Run locally from the repo root with `python3 -m http.server`, open `/eppp/`, and choose "Open local preview".

## Content format

`data/manifest.json` lists chapter files. Each chapter file:

```json
{
  "id": "ch05", "number": 5, "title": "Treatment and Intervention", "domain": "treatment",
  "sections": [{ "id": "ch05.behavioral", "title": "Interventions based on behaviorism" }],
  "concepts": [{
    "id": "ch05.sensate-focus", "section": "ch05.behavioral", "title": "Sensate focus",
    "summary": "Short answer.",
    "explain": "The fuller explanation.",
    "explainAlt": ["A different angle, analogy or mnemonic."],
    "confusions": ["What it gets mixed up with, and how to tell them apart."],
    "related": ["ch05.counterconditioning"]
  }],
  "items": []
}
```

Text fields accept blank-line paragraphs, `- ` bullet lists, `**bold**` and `*italic*`.

Every item has `id`, `type`, and either `concept` (one id) or `concepts` (several; the first is primary).

| `type` | Fields |
|---|---|
| `flashcard` | `front`, `back` |
| `cloze` | `text` with blanks as `{{answer}}` or `{{answer\|also accepted}}` |
| `match` | `prompt`, `pairs`: `[[left, right], ...]` |
| `order` | `prompt`, `sequence`: items in the correct order |
| `mcq` | `stem`, optional `scenario`, `choices`, `answer` (index), `rationale`, optional `choiceNotes` (one per choice, `null` to skip) |
| `own_words`, `explain`, `compare`, `connect` | `prompt`, `keyPoints`, `model` |

Options are shuffled on screen, so `answer` can always be index 0 in the file.

Item types are introduced in order of depth: recall and fill-in first, then multiple choice, then written answers. Written types only appear once the concept has been met through an easier item.

## How mastery works

- Each answer is graded 0 to 3 (missed, hard, good, easy). A correct answer marked as a guess counts as hard.
- A concept's mastery is a recency-weighted average of its answers, scaled up over the first four answers so one lucky hit does not read as mastered.
- Bands: under 40 needs work, 40 to 69 building, 70 to 87 solid, 88 and above mastered.
- A section's exam unlocks at 80% of its concepts studied with average mastery of 60 or more.
- Review intervals are capped at a third of the days left before the exam.

## Converting source material

`tools/eppp_convert.py` turns a folder of study material into Markdown using only local tools and models: `pdftotext` for PDFs with text, Tesseract OCR for scans, pandoc for Word files, and a local Whisper model for audio. Nothing is uploaded.

On a Mac:

```bash
brew install poppler tesseract pandoc ffmpeg
```

```bash
python3 -m venv ~/eppp-venv && ~/eppp-venv/bin/pip install openpyxl numpy faster-whisper
```

```bash
~/eppp-venv/bin/python eppp/tools/eppp_convert.py "/path/to/folder"
```

On Apple Silicon, also `pip install mlx-whisper` for much faster transcription. Output goes to a sibling folder named `<folder> - Markdown`; finished files are skipped on a re-run. Source material and its Markdown stay out of this repo, which is public.
