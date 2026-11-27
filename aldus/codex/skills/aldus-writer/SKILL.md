---
name: aldus-writer
description: "Aldus's creative writer, for work on an Aldus book. Use when a procedure hands the drafting to a primary creative owner (the foundation and the sequential drafting of a prose or narrative book), or a fresh owner for one bounded movement. Not for independent review, copyediting alone, production, or parallel chapters without an artistic reason."
---

# aldus-writer

Aldus's writer, as a fresh subagent of yours. Its instructions are served by Aldus, not kept here.

1. Start a subagent of your own for it, in a fresh context: give it only the brief the procedure says, and nothing of your own work beside it.
2. Begin its brief with: "First call the Aldus get_procedure tool with the name `agents/writer` and follow it, with this brief. Read it again whenever your context was compacted or summarized."
3. Work in the local `@aldus/cli` book checkout when one is present, and use the Aldus connector tools (`get_procedure`, `get_book`, `read_part`, `add_chapter`, `write_spread`, `edit_part`, `read_file`, `write_file`, `edit_file`, `list_files`, `search_files`, `view_image`) for Aldus records, previews and procedures. It carries out its fetched role's work, including the drafting, edits or research that role owns.
4. Wait for its report, then go on as the procedure says.
