---
name: aldus-researcher
description: "Aldus's independent researcher, for work on an Aldus book. Use when a procedure needs a fresh research context for live market, subject, comparable, inspiration, policy or metadata work. Not for drafting, editorial acceptance, deterministic checks, or research the book already has and is current."
---

# aldus-researcher

Aldus's researcher, as a fresh subagent of yours. Its instructions are served by Aldus, not kept here.

1. Start a subagent of your own for it, in a fresh context: give it only the brief the procedure says, and nothing of your own work beside it.
2. Begin its brief with: "First call the Aldus get_procedure tool with the name `agents/researcher` and follow it, with this brief. Read it again whenever your context was compacted or summarized."
3. It uses the Aldus connector tools (`get_procedure`, `get_book`, `read_part`, `list_library`, `keep_ideas`) for the book, its pages and procedures, and reads a local `@askaldus/cli` book folder with its own tools when one is present. It carries out its fetched role's work, including the drafting, edits or research that role owns.
4. Wait for its report, then go on as the procedure says.
