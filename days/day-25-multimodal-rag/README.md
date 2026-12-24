# Day 25 - Multimodal RAG: PDFs, images, charts and scans

**Goal:** answer questions over documents that aren't plain text - slides, scanned PDFs, diagrams,
screenshots, charts.

Everything you have indexed so far was text. Real document collections are not: the quarterly numbers are in a bar chart, the system design is a diagram, and the signed contract is a scan. **Multimodal** RAG means retrieval and generation over content in more than one form, here text plus images. Today you build the most practical version, in which images are found through text descriptions and answered from the original pixels.

## Why text-only RAG misses these documents

A text pipeline can only retrieve what the loader extracted. On Day 3 you saw that `pypdf` reads a PDF's text layer, and that a scanned PDF has no text layer, so the loader returns an empty string and the document silently vanishes from the index. The same thing happens at a smaller scale inside ordinary PDFs. A chart is stored as an image or as drawing commands. The loader keeps the caption "Figure 3: Revenue by quarter" and drops the bars, so the index knows a revenue chart exists and has no idea what it shows.

The result is a specific, hard-to-notice failure. Questions about the visual content retrieve the surrounding prose, the model answers from that prose, and nothing in the output tells you the chart was never read. If the numbers a user wants exist only in a figure, the system cannot answer, and a system with a weak grounding prompt will guess. Before choosing a strategy, look at a sample of your documents and count how much of the information is carried by images.

## Three strategies

**Text extraction** treats the problem as a loading problem. For scans you run **OCR** (optical character recognition, software that turns a picture of text into characters; Tesseract is the common open-source engine) and feed the result into the normal pipeline. This works for pages that are images of text. It does nothing for charts and diagrams, where the information is in shapes and positions.

**Caption-then-embed** uses a vision model at indexing time to write a detailed text description of each image, embeds the description, and retrieves on it. At answer time the original image, not the caption, goes to the model. **Native multimodal** input skips retrieval: you pass the PDF or the images in the request and the model reads them directly. A fourth option, multimodal embeddings, embeds the image itself so that no caption is needed; it is covered under In production.

| Strategy | How | Good for |
| --- | --- | --- |
| Text extraction | `pypdf` or OCR, then normal RAG | text-heavy PDFs, clean scans |
| Caption-then-embed | vision model describes each image; embed the description; answer from the original image | charts, diagrams, slides |
| Native multimodal | send the PDF or page images in the request | small and medium documents, complex layouts |
| Multimodal embeddings | embed page images directly (ColPali, Voyage multimodal models) | large visual collections |

## How caption-then-embed works

`multimodal_rag.py index` walks `data/multimodal/`, sends each image to the fast model with the instruction to describe it "for a search index: what it is, all visible text, numbers, labels, and what it shows", and saves the captions to `.rag_index/captions.json`. This is the only expensive step and it runs once per image. The caption is a search key, so it is written for recall: every label and number that a future question might mention should appear in it.

`multimodal_rag.py ask` embeds the captions, retrieves the top two for the question, and then builds the answering request from the two original image files plus the question. The caption has done its job once the right file is found. Answering from the image matters because a caption is a lossy summary written before anyone knew the question. A caption might say the line "rises and then falls"; the user asks for the value in week 4; only the image has it.

## Worked example: thin captions against detailed captions

Suppose the folder holds three images: an architecture diagram, a quarterly revenue bar chart and a latency line chart. The scores below were measured with this repo's MiniLM embedder on two sets of hand-written captions. The thin set is one generic sentence per image, such as "A system architecture diagram." The detailed set lists the visible labels, for example the boxes in the diagram (load balancer, API gateway, deploy service, Postgres, Redis) and the arrows between them.

For the question "What does the architecture diagram show?" both sets retrieve the diagram first: 0.752 with thin captions, 0.490 with detailed ones. Broad questions match generic captions well. Now ask "Does the deploy service talk to Redis?". With thin captions the diagram scores 0.140 and the latency chart 0.115, a margin of 0.025, which is close to a coin toss and would not survive a folder of a few hundred images. With detailed captions the diagram scores 0.472 and the runner-up 0.083, a margin of 0.389.

The conclusion carries to real collections. Users ask about specifics, and a specific question can only match a caption that contains the specific. The indexing prompt in the script asks for all visible text and numbers for this reason, and it is the first thing to check when multimodal retrieval misses.

## Claude's native document and image input

Claude accepts images and PDFs as content blocks next to text. An image is an `image` block; a PDF is a `document` block. For a PDF, each page is supplied to the model both as extracted text and as an image of the page, so tables, charts and layout are visible along with the words. Setting `"citations": {"enabled": True}` on the document makes the response carry page-level citations; `ask_pdf()` in the script reads `start_page_number` from each one and prints the page numbers after the text.

At the time of writing, a request can carry a PDF of up to 32 MB and 600 pages. Those are ceilings, not a recommendation: every page is paid for as input tokens on every request, so asking ten questions of one large PDF pays for the whole file ten times. Uploading the file once through the Files API and passing its `file_id` avoids resending the bytes, and prompt caching on the document block reduces the cost of repeated reads. For a single contract or report, native input is the least code and the highest fidelity. For a library of documents, you still need retrieval to choose which pages to send.

```python
{"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": b64}}
{"type": "image",    "source": {"type": "base64", "media_type": "image/png",       "data": b64}}
```

## What it costs and where it breaks

Images are priced in tokens according to their pixel dimensions. The exact rule depends on the model; Anthropic's vision documentation has long given width times height divided by 750 as an estimate, which puts a 1,000 by 1,000 pixel image at about 1,333 tokens. Carry that through a collection of 200 slides. Sending all of them with every question is about 267,000 image tokens per request. Captioning them once costs 200 fast-model calls, after which each question sends two images, about 2,700 tokens. Retrieval is what makes the visual collection affordable.

The weak point is the caption. A vision model can misread a small axis label or skip a legend, and an image with a wrong or thin caption is unreachable no matter how good the answering model is. First attempts usually go wrong in one of three ways: answering from the caption instead of the image, captioning with a vague prompt, or downscaling images until small text is illegible. Sample twenty captions by hand before you trust the index, and keep image resolution high enough that you can read the smallest label yourself.

## In production

ColPali (Faysse et al., 2024, "ColPali: Efficient Document Retrieval with Vision Language Models") removes the captioning step. It feeds an image of each page to a vision language model and keeps one embedding per image patch, then scores a query against a page with the late-interaction method from ColBERT: each query token is matched to its best patch and the matches are summed. The paper reports that this beats pipelines built from OCR, layout detection and captioning on its visual document benchmark, ViDoRe.

The cost is storage. A page becomes on the order of a thousand vectors instead of one, so an index of the same documents is far larger and needs a store that supports multi-vector scoring. Choose it when your documents are dominated by layout and figures and caption quality is your measured bottleneck. For a few hundred images, captions and a single-vector store remain the cheaper design.

## Run it

Put some PNG/JPG images (charts, diagrams, screenshots) and/or PDFs into `data/multimodal/`, then:

```bash
python days/day-25-multimodal-rag/multimodal_rag.py index                  # caption every image (once)
python days/day-25-multimodal-rag/multimodal_rag.py ask "What does the architecture diagram show?"
python days/day-25-multimodal-rag/multimodal_rag.py pdf path/to/file.pdf "Summarise the key numbers"
```

## Exercises

1. Render PDF pages to images (`pymupdf`) and caption each page - a "page-level" visual index.
2. Store captions *and* extracted text per page; fuse both in hybrid search.
3. Ask for page citations on a PDF and print the page numbers.
