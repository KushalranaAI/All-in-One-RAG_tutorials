# Day 03 - Loading documents (Markdown, PDF, web pages)

**Goal:** turn messy real-world files into clean text plus metadata.

A retriever can only return what the loader extracted. If a PDF comes out as scrambled columns, or a web page comes out with its navigation menu and cookie banner attached, those strings are embedded, stored and later handed to the model as evidence. **Document loading** is the step that reads each source format and produces plain text plus a record of where the text came from. It is the least interesting step to write and the one whose mistakes are hardest to see later.

## Why loading matters

Everything after this step treats the text as true. The chunker cuts whatever it is given, the embedding model turns it into vectors, and the retriever ranks those vectors. None of them can tell a paragraph of policy from a page footer. A footer that appears on all 40 pages of a PDF becomes 40 near-identical strings spread across the index, and a query that happens to share words with it ("confidential", the product name, a version number) pulls back footers instead of content.

The second reason is that a loading failure is silent. A scanned PDF has no text layer, so a text extractor returns an empty string for every page, the index builds without an error, and the document is missing from every answer. A wrong text encoding replaces accented characters with garbage and the pipeline carries on. You find out weeks later, from a user who asks about a document that you believe is indexed. So the loader needs checks of its own, which the rest of this lesson builds.

## A document = text + metadata

The output of loading is a list of `Document` objects, defined in `rag_common/loaders.py`. `text` is the cleaned content. **Metadata** is a dictionary of facts about the text that are not part of it: the file path or URL it came from, a title, a page number, a last-modified date, an owner.

```python
@dataclass
class Document:
    text: str
    metadata: dict   # {"source": "data/pricing.md", "title": "pricing", "page": 3, ...}
```

Metadata looks optional on day 3 and is required by day 7. It is what lets an answer cite `refund_policy` instead of "a document", what lets a query be restricted to one department or one date range (Day 11), and what lets a nightly job skip files that have not changed (Day 30). Metadata is copied onto every chunk cut from the document, so a field you forget to capture here cannot be recovered later without re-loading everything. Always keep `source`; add `title`, `page`, `url`, `updated_at` and access-control fields as soon as you know you will filter on them.

## Common sources and tools

Each format fails in its own way, and the loader has to know how. Plain text and Markdown fail on encoding: `load_file` reads with `encoding="utf-8", errors="ignore"`, which never crashes but drops bytes it cannot decode. PDF is a page-layout format, not a text format: it stores instructions for placing glyphs at coordinates, and the extractor has to guess the reading order. `load_file` uses `pypdf` and joins the text of each page with a blank line. Two-column layouts can come out interleaved, tables lose their row and column structure, and scanned pages yield nothing until you run optical character recognition (OCR).

HTML has the opposite problem: the text is all there, wrapped in markup that is mostly not content. `load_url` parses the page with BeautifulSoup, deletes the `script`, `style`, `nav`, `footer` and `header` elements, and keeps the remaining text with the page title as metadata. Database rows and API responses are not documents at all until you render them as sentences, which is Day 26.

| Source | Tool | Watch out for |
| --- | --- | --- |
| `.md` / `.txt` | `Path.read_text()` | encoding (use `utf-8`, `errors="ignore"`) |
| PDF | `pypdf` (basic), `pymupdf`, `unstructured`, or Claude's native PDF input (Day 25) | multi-column layouts, tables, scanned pages need OCR |
| HTML | `requests` + `BeautifulSoup` | strip `script/style/nav/footer` |
| Word / PowerPoint | `python-docx`, `python-pptx` | headers and footers repeated on every page |
| Databases / APIs | your own code | turn rows into readable sentences (Day 26) |

## Worked example: clean, then fingerprint

`clean()` in `load_docs.py` applies three rules in order: convert Windows line endings to `\n`, collapse every run of spaces and tabs to one space, and reduce three or more consecutive newlines to exactly two. Take the 46-character string `"Refunds\r\n\r\n\r\n\r\nMonthly plans:\t\t14   days.\r\n   "`. After the three rules and a final `strip()` it is `"Refunds\n\nMonthly plans: 14 days."`, 32 characters. The heading is still separated from the body by one blank line, which the chunker will use tomorrow; the 14 characters removed carried no meaning.

The script then computes a **content hash**: the SHA-256 digest of the cleaned text. Two files with identical cleaned text get the same hash, so duplicates are detected without comparing texts pairwise, and a file whose hash matches the stored one can be skipped at re-index time. The script prints the first 12 hexadecimal characters, which is 48 bits. Among one million documents, the chance that any two different texts share a 48-bit prefix is about n² / 2⁴⁹ = 10¹² / (5.6 × 10¹⁴) ≈ 0.2%. That is fine for a printout and too high for a key, so store the full 64-character digest in metadata.

## What it costs and where it breaks

Loading is cheap in compute and expensive in attention. Reading and cleaning the seven handbook files takes milliseconds; the cost is the per-format rules you have to write and keep correct as sources change. Cleaning rules also cut both ways. Collapsing whitespace is safe for prose and destroys the alignment of a plain-text table or the indentation of Python code. Removing "boilerplate that repeats on every page" by pattern can delete a legal notice the user asks about. Keep structure that carries meaning: headings, list markers and code fences help both the chunker and the model.

The mistakes engineers make first are these. They load a folder, see no exception and assume success; print the character count per document, as `describe()` does, and investigate anything near zero. They strip all structure to get "clean" text and lose the headings that tomorrow's chunker needs. They keep `source` and forget the page number, so answers cannot point to a page. And they re-embed the whole corpus on every run because nothing records which files changed, which the content hash solves.

## In production

The `unstructured` library exists because flat text is not enough for mixed corpora. Its partition functions return a list of typed elements, such as `Title`, `NarrativeText`, `ListItem` and `Table`, each with metadata that includes the file name and, for paged formats, the page number. A chunker can then start a new chunk at each `Title` and keep a `Table` whole.

The failure it does not prevent is the empty document: a scanned PDF passed to a text extractor returns nothing and raises nothing. Add one assertion to your loader that fails when a document has fewer characters than a threshold you choose per page, and route those files to OCR or to Claude's PDF input (Day 25).

## Run it

```bash
python days/day-03-document-loading/load_docs.py
python days/day-03-document-loading/load_docs.py --url https://en.wikipedia.org/wiki/Retrieval-augmented_generation
python days/day-03-document-loading/load_docs.py --pdf path/to/file.pdf
```

The first command loads the seven handbook files and prints, for each, its title, its length after cleaning (for example 799 characters for `api_rate_limits`), the hash prefix and the first 90 characters. Add `--url` to see how much of a real web page survives the tag stripping, and `--pdf` with a file of your own to see what `pypdf` makes of its layout.

## Exercises

1. Add `.html` support to `load_file` using BeautifulSoup.
2. Store a SHA-256 of each document's text in metadata, and skip re-indexing unchanged files.
3. Load a PDF one page at a time and keep `page` in metadata so answers can cite page numbers.
