"""Convert a folder of study material to Markdown, entirely on this computer.

  PDF with a text layer -> pdftotext                    -> Markdown
  scanned PDF           -> tesseract OCR                -> Markdown
  .docx / .doc          -> pandoc                       -> Markdown
  .xlsx                 -> openpyxl                     -> Markdown tables
  .mp3 / .m4a / .wav    -> Whisper speech-to-text model -> Markdown transcript

No file leaves the computer and no paid service is used. The speech model is
downloaded once (a few hundred MB) the first time audio is transcribed.

usage:
  python3 eppp_convert.py "<folder>" [--out "<folder>"] [--only text] [--skip-audio] [--model NAME] [--force]

Output mirrors the input folder structure. Finished files are skipped on a
re-run, so it is safe to stop (Ctrl-C) and start again.
"""
import hashlib, html, os, platform, re, shutil, statistics, subprocess, sys, tempfile, time
import xml.etree.ElementTree as ET
from multiprocessing import Pool

os.environ["OMP_THREAD_LIMIT"] = "1"
CACHE = os.path.join(tempfile.gettempdir(), "eppp_convert_ocr_cache")
AUDIO = (".mp3", ".m4a", ".wav", ".m4b", ".aac")
BULLET = re.compile(r"^\s*([•●○■▪◦·»■□▫\*\-–—»>]|o|e|¢|©|®)\s+(?=\S)")
TRUE_BULLET = re.compile(r"^\s*[•●○■▪◦·□▫\*\-–—»]\s+(?=\S)")
NUMBERED = re.compile(r"^\s*(\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\(?[ivxIVX]{1,5}[.)])\s+(?=\S)")
OPTION = re.compile(r"^\s*\(?([a-eA-E])[.)]\s+(?=\S)")


def run(cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, **kw)


def pdf_pages(path):
    out = run(["pdfinfo", path]).stdout.decode("utf-8", "replace")
    m = re.search(r"^Pages:\s+(\d+)", out, re.M)
    return int(m.group(1)) if m else 0


# ---------- front end 1: text-layer PDF ----------
def pages_from_text_layer(path):
    xml = run(["pdftotext", "-bbox-layout", path, "-"]).stdout.decode("utf-8", "replace")
    xml = re.sub(r"<!DOCTYPE[^>]*>", "", xml)
    xml = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", xml)  # characters XML does not allow
    xml = re.sub(r'\sxmlns="[^"]+"', "", xml, count=1)
    root = ET.fromstring(xml)
    pages = []
    for pg in root.iter("page"):
        W, H = float(pg.get("width")), float(pg.get("height"))
        paras = []
        for block in pg.iter("block"):
            lines = []
            for ln in block.iter("line"):
                words = [w.text or "" for w in ln.iter("word")]
                if not words:
                    continue
                x0, y0, x1, y1 = (float(ln.get(k)) for k in ("xMin", "yMin", "xMax", "yMax"))
                lines.append(dict(x0=x0, y0=y0, x1=x1, y1=y1, size=y1 - y0, text=" ".join(words), conf=100.0))
            if lines:
                paras.append(lines)
        pages.append(dict(W=W, H=H, paras=paras))
    return pages


# ---------- front end 2: OCR ----------
def ocr_page(args):
    path, n, key = args
    d = os.path.join(CACHE, key)
    os.makedirs(d, exist_ok=True)
    out = os.path.join(d, f"p{n:04d}.hocr")
    if not os.path.exists(out):
        with tempfile.TemporaryDirectory() as tmp:
            base = os.path.join(tmp, "pg")
            run(["pdftoppm", "-r", "250", "-gray", "-f", str(n), "-l", str(n), "-png", path, base])
            img = os.path.join(tmp, sorted(os.listdir(tmp))[0])
            run(["tesseract", img, out[:-5] + ".tmp", "--psm", "3", "-l", "eng", "hocr"])
        os.replace(out[:-5] + ".tmp.hocr", out)
    return n, out


def parse_hocr(path):
    text = open(path, encoding="utf-8").read()
    m = re.search(r"class='ocr_page'[^>]*title='[^']*bbox (\d+) (\d+) (\d+) (\d+)", text)
    W, H = (float(m.group(3)), float(m.group(4))) if m else (2125.0, 2750.0)
    paras = []
    for par in re.split(r"<p class='ocr_par'", text)[1:]:
        lines = []
        for ln in re.split(r"<span class='ocr(?:_line|_header|_caption|_textfloat)'", par)[1:]:
            head = ln.split(">", 1)[0]
            b = re.search(r"bbox (\d+) (\d+) (\d+) (\d+)", head)
            s = re.search(r"x_size ([\d.]+)", head)
            words, confs = [], []
            for wm in re.finditer(r"<span class='ocrx_word'[^>]*x_wconf (\d+)[^>]*>(.*?)</span>", ln, re.S):
                w = html.unescape(re.sub(r"<[^>]+>", "", wm.group(2))).strip()
                if w:
                    words.append(w)
                    confs.append(float(wm.group(1)))
            if not words or not b:
                continue
            x0, y0, x1, y1 = map(float, b.groups())
            lines.append(dict(x0=x0, y0=y0, x1=x1, y1=y1, size=float(s.group(1)) if s else y1 - y0,
                              text=" ".join(words), conf=sum(confs) / len(confs)))
        if lines:
            paras.append(lines)
    return dict(W=W, H=H, paras=paras)


def pages_from_ocr(path, pool):
    key = hashlib.sha1(open(path, "rb").read()).hexdigest()[:16]
    n = pdf_pages(path)
    done = dict(pool.imap_unordered(ocr_page, [(path, i, key) for i in range(1, n + 1)]))
    return [parse_hocr(done[i]) for i in range(1, n + 1)]


# ---------- shared assembly ----------
def norm(s):
    return re.sub(r"[^a-z#]+", "", re.sub(r"\d+", "#", s.lower()))


def assemble(title, pages, ocr):
    all_lines = [l for p in pages for par in p["paras"] for l in par]
    if not all_lines:
        return f"# {title}\n\n*(No text could be extracted from this file.)*\n", 0, 0.0, []
    sizes = []
    for l in all_lines:
        sizes += [l["size"]] * max(1, len(l["text"].split()))
    body = statistics.median(sizes)

    # Running headers/footers: text in the top or bottom band that repeats across pages.
    counts = {}
    for p in pages:
        seen = set()
        for par in p["paras"]:
            for l in par:
                if l["y1"] < 0.09 * p["H"] or l["y0"] > 0.91 * p["H"]:
                    seen.add(norm(l["text"]))
        for k in seen:
            counts[k] = counts.get(k, 0) + 1
    need = max(3, 0.2 * len(pages))
    repeated = {k for k, v in counts.items() if v >= need and k}

    out = [f"# {title}", ""]
    low = []
    words_total, conf_sum = 0, 0.0
    carry = None  # index in `out` of a paragraph that may continue on the next page
    for pn, p in enumerate(pages, 1):
        W, H = p["W"], p["H"]
        kept = []
        pw, pc = 0, 0.0
        for par in p["paras"]:
            lines = []
            for l in par:
                edge = l["y1"] < 0.09 * H or l["y0"] > 0.91 * H
                t = l["text"].strip()
                if edge and (norm(t) in repeated or re.fullmatch(r"[\W\d]{0,8}", t) or len(t) < 4):
                    continue
                if ocr and len(re.sub(r"[^A-Za-z0-9]", "", t)) < 2 and l["conf"] < 75:
                    continue  # speckle, punch holes
                if ocr and l["conf"] < 35 and len(t) < 12:
                    continue
                lines.append(l)
                n = len(t.split())
                pw += n
                pc += l["conf"] * n
            if lines:
                kept.append(lines)
        words_total += pw
        conf_sum += pc
        if ocr and pw and pc / pw < 78:
            low.append(pn)
        if ocr and pw < 15:
            low.append(pn)
        out += [f"<!-- page {pn} -->", ""]
        if not kept:
            continue
        xs = sorted(l["x0"] for par in kept for l in par if len(l["text"].split()) >= 4) or [min(l["x0"] for par in kept for l in par)]
        margin = xs[len(xs) // 10]
        unit = 0.04 * W
        first_block = True
        list_level = -1
        for par in kept:
            # Split a detected paragraph wherever a line starts a new bullet or numbered item.
            groups = []
            for l in par:
                starts = TRUE_BULLET.match(l["text"]) or NUMBERED.match(l["text"]) or (BULLET.match(l["text"]) and l["x0"] > margin + 0.4 * unit)
                if starts or not groups:
                    groups.append([l])
                else:
                    groups[-1].append(l)
            for g in groups:
                text = g[0]["text"].strip()
                for l in g[1:]:
                    nxt = l["text"].strip()
                    if text.endswith("-") and nxt[:1].islower() and not text.endswith(" -"):
                        text = text[:-1] + nxt
                    else:
                        text += " " + nxt
                text = re.sub(r"\s+", " ", text).strip()
                if not text:
                    continue
                if ocr and len(re.sub(r"[^A-Za-z0-9]", "", text)) <= 2 and g[0]["x1"] < margin + 0.3 * unit:
                    continue  # punch-hole and staple marks in the left margin
                size = statistics.median(l["size"] for l in g)
                nwords = len(text.split())
                letters = re.sub(r"[^A-Za-z]", "", text)
                caps = bool(letters) and sum(c.isupper() for c in letters) / len(letters) > 0.8
                ratio = size / body
                depth = max(0, min(5, round((g[0]["x0"] - margin) / unit)))
                kind = "p"
                wordy = len(letters) >= 4
                if wordy and nwords <= 18 and ratio >= 1.5:
                    line = "## " + text
                    kind = "h"
                elif wordy and nwords <= 18 and ratio >= 1.22:
                    line = "### " + text
                    kind = "h"
                elif nwords <= 14 and caps and len(letters) >= 4 and not OPTION.match(text):
                    line = "#### " + text
                    kind = "h"
                elif TRUE_BULLET.match(text) or (BULLET.match(text) and depth >= 1):
                    level = min(max(0, depth - 1), list_level + 1) if list_level >= 0 else 0
                    line = "  " * level + "- " + BULLET.sub("", text, count=1)
                    kind = "li"
                elif NUMBERED.match(text):
                    line = text
                    kind = "num"
                else:
                    line = text
                # A paragraph cut by the page break continues on the next page.
                if first_block and carry is not None and kind == "p" and text[:1].islower():
                    prev = out[carry]
                    out[carry] = (prev[:-1] + text) if prev.endswith("-") else (prev + " " + text)
                    first_block = False
                    continue
                first_block = False
                list_level = (len(line) - len(line.lstrip())) // 2 if kind == "li" else -1
                if kind in ("li", "num") and out and out[-1] == "" and len(out) >= 2 and re.match(r"^\s*(- |\(?\w{1,5}[.)] )", out[-2]):
                    out.pop()  # keep consecutive list items tight
                out += [line, ""]
                carry = len(out) - 2 if kind == "p" and not re.search(r"[.!?:;\"”)]$", text) else None
    md = "\n".join(out).rstrip() + "\n"
    md = re.sub(r"\n{3,}", "\n\n", md)
    return md, words_total, (conf_sum / words_total if words_total else 0.0), sorted(set(low))


def convert_pdf(path, title, pool):
    n = pdf_pages(path)
    chars = len(run(["pdftotext", path, "-"]).stdout)
    pages = None
    if n and chars / n >= 200:
        try:
            pages, ocr = pages_from_text_layer(path), False
        except ET.ParseError:
            pages = None  # damaged text layer: fall back to reading the page images
    if pages is None:
        pages, ocr = pages_from_ocr(path, pool), True
    md, words, conf, low = assemble(title, pages, ocr)
    note = "> Text recognised from a scanned copy. Expect occasional misread characters; tables and figures may be garbled.\n\n" if ocr else ""
    md = md.replace("\n\n", "\n\n" + note, 1) if note else md
    return md, dict(pages=n, words=words, method="ocr" if ocr else "text", conf=round(conf, 1), low=low)


def convert_word(path, title):
    src = path
    tmp = None
    if path.lower().endswith(".doc"):
        tmp = tempfile.mkdtemp()
        if shutil.which("textutil"):
            src = os.path.join(tmp, "converted.docx")
            run(["textutil", "-convert", "docx", "-output", src, path])
        elif shutil.which("soffice"):
            run(["soffice", "--headless", "--convert-to", "docx", "--outdir", tmp, path], env={**os.environ, "HOME": tmp})
            src = next((os.path.join(tmp, f) for f in os.listdir(tmp) if f.endswith(".docx")), None)
        else:
            raise RuntimeError("old .doc files need LibreOffice (or macOS textutil)")
        if not src or not os.path.exists(src):
            raise RuntimeError("could not convert the .doc file")
    md = run(["pandoc", src, "-t", "markdown_strict+fancy_lists+startnum+pipe_tables", "--wrap=none"]).stdout.decode("utf-8", "replace")
    md = re.sub(r"</?u>", "", md)
    md = re.sub(r"^(\s*)(\d+)\\\.", r"\1\2.", md, flags=re.M)
    md = re.sub(r"\\([()\[\]_'\"#*<>~-])", r"\1", md)
    md = re.sub(r"(?m)^([ \t]*(?:[A-Za-z]|\d{1,3})\.)[ \t]{2,}", r"\1 ", md)
    md = re.sub(r"(?m)^(\s*[A-Za-z])\\\.", r"\1.", md)
    for _ in range(6):
        md = re.sub(r"(?m)^(\s*[A-Ea-e][.)] [^\n]*)\n\n(?=\s*[B-Eb-e][.)] )", r"\1\n", md)
    md = re.sub(r"\n{3,}", "\n\n", md).strip() + "\n"
    if not md.lstrip().startswith("# "):
        md = f"# {title}\n\n" + md
    return md, dict(pages="", words=len(md.split()), method="pandoc", conf="", low=[])


def convert_xlsx(path, title):
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True)
    out = [f"# {title}", ""]
    for ws in wb.worksheets:
        rows = [[("" if c is None else str(c)).replace("|", "\\|").replace("\n", " ") for c in r] for r in ws.iter_rows(values_only=True)]
        rows = [r for r in rows if any(c.strip() for c in r)]
        if not rows:
            continue
        width = max(max((i + 1 for i, c in enumerate(r) if c.strip()), default=0) for r in rows)
        rows = [r[:width] + [""] * (width - len(r)) for r in rows]
        out += [f"## {ws.title}", "", "| " + " | ".join(rows[0]) + " |", "|" + " --- |" * width]
        out += ["| " + " | ".join(r) + " |" for r in rows[1:]]
        out.append("")
    md = "\n".join(out).rstrip() + "\n"
    return md, dict(pages="", words=len(md.split()), method="openpyxl", conf="", low=[])


# ---------- audio ----------
_model = {}


def stamp(sec):
    sec = int(sec)
    return f"{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}" if sec >= 3600 else f"{sec // 60}:{sec % 60:02d}"


def transcribe_segments(path, model_name):
    """Return (duration_seconds, [(start, end, text), ...]) using whichever local Whisper is installed."""
    prompt = "EPPP psychology licensing exam review lecture."
    apple = platform.system() == "Darwin" and platform.machine() == "arm64"
    if apple and "fw" not in _model:
        try:
            import mlx_whisper  # fastest on Apple Silicon
            repo = model_name or "mlx-community/whisper-large-v3-turbo"
            res = mlx_whisper.transcribe(path, path_or_hf_repo=repo, initial_prompt=prompt, language="en")
            segs = [(s["start"], s["end"], s["text"].strip()) for s in res.get("segments", [])]
            return (segs[-1][1] if segs else 0), segs
        except ImportError:
            pass
    import numpy as np
    from faster_whisper import WhisperModel
    if "fw" not in _model:
        _model["fw"] = WhisperModel(model_name or "small.en", device="cpu", compute_type="int8", cpu_threads=os.cpu_count() or 4)
    raw = run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", "16000", "-"]).stdout
    audio = np.frombuffer(raw, dtype=np.float32)
    segs, _ = _model["fw"].transcribe(audio, beam_size=1, vad_filter=True, initial_prompt=prompt)
    return len(audio) / 16000, [(s.start, s.end, s.text.strip()) for s in segs]


def convert_audio(path, title, model_name):
    dur, segs = transcribe_segments(path, model_name)
    paras, cur, start = [], [], 0.0
    for st, en, text in segs:
        if not cur:
            start = st
        cur.append(text)
        if en - start >= 60:  # one paragraph per minute or so
            paras.append((start, " ".join(cur)))
            cur = []
    if cur:
        paras.append((start, " ".join(cur)))
    folder = os.path.basename(os.path.dirname(path))
    out = [f"# {folder}: {title}", "",
           f"> Machine transcript of an audio lecture ({stamp(dur)} long). Names and technical terms may be misheard.", ""]
    for st, text in paras:
        out += [f"**[{stamp(st)}]** {text}", ""]
    md = "\n".join(out).rstrip() + "\n"
    return md, dict(pages=stamp(dur), words=sum(len(p[1].split()) for p in paras), method="whisper", conf="", low=[])


def check_tools(need_audio):
    missing = [t for t in ("pdftotext", "pdftoppm", "pdfinfo", "tesseract", "pandoc") if not shutil.which(t)]
    if need_audio and not shutil.which("ffmpeg"):
        missing.append("ffmpeg")
    if missing:
        names = sorted({"pdftotext": "poppler", "pdftoppm": "poppler", "pdfinfo": "poppler"}.get(t, t) for t in missing)
        sys.exit("Missing tools: " + ", ".join(missing) + "\nOn a Mac, install them with:  brew install " + " ".join(dict.fromkeys(names)))


def main():
    args = sys.argv[1:]
    if not args or args[0].startswith("-"):
        sys.exit(__doc__)
    raw = os.path.abspath(os.path.expanduser(args[0]))

    def opt(name):
        return args[args.index(name) + 1] if name in args and args.index(name) + 1 < len(args) else None

    dest = os.path.abspath(os.path.expanduser(opt("--out") or raw.rstrip("/") + " - Markdown"))
    only, model_name = opt("--only"), opt("--model")
    force, skip_audio = "--force" in args, "--skip-audio" in args
    kinds = (".pdf", ".docx", ".doc", ".xlsx") + (() if skip_audio else AUDIO)
    files = []
    for d, _, names in os.walk(raw):
        for n in sorted(names):
            rel = os.path.relpath(os.path.join(d, n), raw)
            if n.startswith(("~$", ".")) or not n.lower().endswith(kinds):
                continue
            if only and only.lower() not in rel.lower():
                continue
            files.append(rel)
    # Documents first (quick), audio last (slow).
    files.sort(key=lambda r: (r.lower().endswith(AUDIO), r.lower()))
    todo = [r for r in files if force or not os.path.exists(os.path.join(dest, os.path.splitext(r)[0] + ".md"))]
    check_tools(any(r.lower().endswith(AUDIO) for r in todo))
    os.makedirs(dest, exist_ok=True)
    print(f"{len(files)} files found, {len(files) - len(todo)} already done, {len(todo)} to convert\nOutput: {dest}", flush=True)
    qpath = os.path.join(dest, "_quality.tsv")
    if not os.path.exists(qpath):
        open(qpath, "w").write("file\tmethod\tpages_or_length\twords\tocr_confidence\tpages_to_check\n")
    failed = 0
    with Pool(min(8, os.cpu_count() or 4)) as pool:
        for i, rel in enumerate(todo, 1):
            src = os.path.join(raw, rel)
            out = os.path.join(dest, os.path.splitext(rel)[0] + ".md")
            title = re.sub(r"\s+", " ", os.path.splitext(os.path.basename(rel))[0].replace("_", " ")).strip()
            t0 = time.time()
            try:
                ext = "." + rel.lower().rsplit(".", 1)[-1]
                if ext == ".pdf":
                    md, q = convert_pdf(src, title, pool)
                elif ext in (".docx", ".doc"):
                    md, q = convert_word(src, title)
                elif ext == ".xlsx":
                    md, q = convert_xlsx(src, title)
                else:
                    md, q = convert_audio(src, title, model_name)
            except KeyboardInterrupt:
                raise
            except Exception as e:  # keep going; report at the end
                err = getattr(e, "stderr", b"") or b""
                failed += 1
                print(f"[{i}/{len(todo)}] FAILED  {rel}\n    {type(e).__name__}: {str(e)[:300]} {err.decode('utf-8', 'replace')[:300]}", flush=True)
                continue
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with open(out + ".part", "w", encoding="utf-8") as f:
                f.write(md)
            os.replace(out + ".part", out)
            with open(qpath, "a") as f:
                f.write(f"{rel}\t{q['method']}\t{q['pages']}\t{q['words']}\t{q['conf']}\t{','.join(map(str, q['low']))}\n")
            print(f"[{i}/{len(todo)}] {q['method']:8} {time.time() - t0:5.0f}s  {q['words']:>7} words  {rel}", flush=True)
    print(f"Done. {len(todo) - failed} converted, {failed} failed. Output: {dest}")


if __name__ == "__main__":
    main()
