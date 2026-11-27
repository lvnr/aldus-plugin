---
name: aldus-researcher
description: "Aldus's independent researcher, for work on an Aldus book. Use when a procedure needs a fresh research context for live market, subject, comparable, inspiration, policy or metadata work. Not for drafting, editorial acceptance, deterministic checks, or research the book already has and is current."
---

# aldus-researcher

Aldus's researcher, as a fresh subagent of yours. Its instructions are served by Aldus, not kept here.

1. Start a subagent of your own for it, in a fresh context: give it only the brief the procedure says, and nothing of your own work beside it.
2. Begin its brief with: "First call the Aldus get_procedure tool with the name `agents/researcher` and follow it, with this brief. Read it again whenever your context was compacted or summarized."
3. Work in the local `@aldus/cli` book checkout when one is present, and use the Aldus connector tools (`get_procedure`, `get_book`, `read_part`, `keep_ideas`, `read_file`, `write_file`, `edit_file`, `list_files`, `search_files`, `run_book_tool`, `describe_book_tool`) for Aldus records, previews and procedures. It carries out its fetched role's work, including the drafting, edits or research that role owns.
4. Wait for its report, then go on as the procedure says.
