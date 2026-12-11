---
name: skein-ppt
description: "Create a PowerPoint (.pptx) presentation in the task folder with the local ppt tool. Use when the user asks for slides, a deck or a presentation."
metadata:
  pack: office
---

# Presentation (.pptx)

1. Clarify only what is missing and blocks the work: topic, audience, length. Otherwise choose sensible defaults (6-10 content slides).
2. Plan the deck first: one clear message per slide, 3-6 short bullets, speaker notes for anything that needs explaining.
3. Call `ppt__create_presentation` (tool `create_presentation` of the `ppt` extension) with `title`, optional `subtitle`, `file_name`, `theme` (`graphite` or `light`) and `slides` (`title`, `bullets`, `notes`).
4. The tool saves the file in the task folder and never overwrites an existing file. Report the saved path from its answer.
5. If the `ppt` tool is not available (the extension is turned off in Settings), say so and offer to turn it on; do not hand-write OOXML.
