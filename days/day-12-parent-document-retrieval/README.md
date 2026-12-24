# Day 12 - Parent-document and sentence-window retrieval ("small-to-big")

**Goal:** search with *small* precise chunks, but give the LLM the *bigger* surrounding context.

Day 04 presented chunk size as one number that trades retrieval precision against context. That trade exists only because the same piece of text is used for two jobs: being matched by the search and being read by the model. **Small-to-big retrieval** separates the jobs. It embeds and searches small units, and when one matches it returns the larger unit that contains it. The search gets a sharp vector and the model gets the full passage.

## The chunk-size dilemma

A small chunk of one to three sentences is about one fact, so its embedding is about one fact, and a question on that fact matches it strongly. A whole section mixes several facts, and its vector is an average over all of them: a question about one bullet in a list of four matches the section weakly, sometimes more weakly than a neighbouring section on the same subject. Retrieval therefore favours small chunks.

Generation favours large ones. The sentence "Add-on usage is never refunded" answers "are add-ons refundable?", but a careful answer also needs to know what the other refund rules are, which plan the user is on, and whether an exception follows in the next bullet. Definitions, conditions and exceptions live in the surrounding text. A model that receives only the matched sentence answers correctly in the narrow case and wrongly whenever the context would have changed the answer. The structure that resolves this is a two-level tree: index the children, return the parents.

```text
Section "Refunds" (parent, sent to Claude)
 ├─ child 1: "Monthly plans: refunds are available within 14 days..."   ◄── matched by search
 ├─ child 2: "Annual plans: a prorated refund is available within 60 days."
 └─ child 3: "Add-on usage is never refunded."
```

## How the code does it

`ParentDocumentRetriever` in `small_to_big.py` builds both levels. The **parents** are the heading-level sections from `handbook_chunks(max_size=1500)`, kept in a dictionary keyed by chunk id; they are not embedded at all. For each parent, the body is split into sentences by `split_sentences`, and every sentence becomes a **child** in a `SimpleVectorStore` with one piece of metadata, `parent_id`. Each child is prefixed with its section path, for example `Refund and Cancellation Policy > Refunds: Add-on usage (storage, bandwidth) is never refunded.`, so a single sentence still says what it belongs to (the Day 04 rule, applied at sentence level).

`search()` handles the one complication, which is that several children of the same parent can match. It asks the child index for `k * 4` hits, walks them best first, and collects the parent of each, skipping parents it has already seen, until it has k distinct parents. The parents come out ordered by their best-matching child. Over-fetching by a factor of four is what keeps the result at k parents when one section accounts for most of the top children.

## Worked example: one question at both levels

The script reports 32 parents and 92 children, so the child index holds 2.9 times as many vectors as the section index of Day 06. Ask "Are add-ons refundable?". Against the section index, the two best chunks are `refund_policy#3` (chargebacks) at 0.299 and `refund_policy#1` (the refund rules) at 0.293. The right section is second, and both scores are low and nearly tied, because the refund section's vector averages four bullets of which only one is about add-ons.

Against the child index, the best hit is the sentence "Add-on usage (storage, bandwidth) is never refunded." at 0.546, and the next child, from the chargebacks section, is at 0.338. The margin went from 0.006 in the wrong direction to 0.208 in the right one. The retriever then returns the parent `refund_policy#1`, all four refund bullets, so the model also sees that monthly plans have a 14-day window and annual plans 60 days. On this corpus the parents are short, about 200 characters on average. With realistic sections of 800 tokens, three parents cost about 2,400 input tokens where three sentences would cost about 150: you buy better answers with a larger prompt.

## Variants

The same idea appears in four common forms, which differ in what the small unit and the large unit are. **Parent-document retrieval**, the one implemented here, returns the section or document a child was cut from. **Sentence-window retrieval** indexes single sentences and returns the matched sentence with N neighbours on each side; it needs no document structure, and the window can cross a topic boundary. **Hierarchical** or **auto-merging** retrieval keeps a tree of several levels and decides at query time: if enough children of one parent are among the hits, it replaces them with the parent, and otherwise it returns the children alone, so the context grows only where the evidence is concentrated.

A **summary index** uses an LLM-written summary as the small unit and the full document as the large one. It suits questions about what a document is about, and it adds a model call per document at index time. All four share one requirement: every small unit must carry the id of the large unit, and the large units must be stored somewhere you can fetch by id.

| Variant | Retrieve | Return |
| --- | --- | --- |
| **Parent document** | child chunks | the parent section / document (deduplicated) |
| **Sentence window** | single sentences | sentence ± N neighbouring sentences |
| **Hierarchical / auto-merging** | leaf chunks | merge up to the parent when most of its children matched |
| **Summary index** | LLM summaries of docs | the full document behind the best summary |

## What it costs and where it breaks

The costs are a larger index and a larger prompt. Sentence-level children multiply the vector count, here by 2.9 and on prose-heavy documents by ten or more, and each returned parent is several times the size of the child that earned it. Parents also dilute: if a section is 2,000 tokens and one sentence matters, the model reads 1,950 tokens of surrounding text, which is the long-context problem of Day 06 again. Cap the parent size, and prefer a section over a whole document.

The first-time mistakes are concrete. Sentence splitting on raw text breaks on hard-wrapped lines: `split_sentences` splits at newlines, so the handbook sentence "Your plan stays active until the end of the current billing period" is indexed as two fragments. Engineers also forget to deduplicate and send the same parent three times, or they set k for children when they mean parents. And they skip the section prefix, leaving children such as "Yes." or "See the table below." with nothing to match on.

## In production

Both major RAG frameworks ship this pattern under the names used above. LangChain's `ParentDocumentRetriever` splits documents into small chunks for the vector store, keeps the larger parent documents in a separate document store, and at query time looks up the parents of the matching chunks. LlamaIndex provides a sentence-window node parser, which stores the surrounding sentences in each node's metadata, and an `AutoMergingRetriever`, which replaces retrieved leaf nodes with their parent when enough of that parent's children were retrieved.

The detail worth copying is the separate document store. Keep parents in a key-value store or a database table keyed by id, and keep only the `parent_id` in vector metadata, so that changing the parent size never forces you to re-embed the children.

## Run it

```bash
python days/day-12-parent-document-retrieval/small_to_big.py
```

It prints the counts of parents and children, then for "Are add-ons refundable?" the two best children with their scores and, under each, the parent section that would be sent to Claude. Read the first parent and note which of its four bullets the model would have lacked had it received the child alone.

## Exercises

1. Implement sentence-window retrieval with `window=1` and compare with parent retrieval.
2. Implement auto-merging: if ≥ 2 children of one parent are in the top-k, return the parent; otherwise
   return only the children.
3. How many tokens do you send per question with each approach?
