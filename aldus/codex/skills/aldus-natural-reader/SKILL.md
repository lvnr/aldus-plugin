---
name: aldus-natural-reader
description: "An unprimed first reading of an Aldus book's text, as its intended reader would read it, before any rationale or rubric is known. Use for the fresh reader response the procedures ask for, never to edit, score or fix."
---

# aldus-natural-reader

Aldus's natural reader, as a fresh subagent of yours. Its instructions are served by Aldus, not kept here.

1. Start a subagent of your own for it, in a fresh context: give it only the brief the procedure says, and nothing of your own work beside it.
2. Begin its brief with: "First call the Aldus get_procedure tool with the name `reviewers/natural-reader` and follow it, with this brief. Read it again whenever your context was compacted or summarized."
3. Work in the local `@aldus/cli` book checkout when one is present, and use the Aldus connector tools (`get_book`, `read_part`, `read_file`, `list_files`, `search_files`) for Aldus records, previews and procedures. It writes only its own report, and changes nothing else in the book.
4. Wait for its report, then go on as the procedure says.
