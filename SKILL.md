---
name: codex-gemini-designer
description: Route design-heavy product, UI, UX, HTML prototype, SVG icon, visual critique, and copy-polish tasks from Codex to Gemini while keeping Codex responsible for implementation, file edits, testing, integration, and final delivery. Use when a request asks Codex to build or improve an interface and would benefit from Gemini's visual/design strengths, or when the user explicitly asks to delegate design work to Gemini.
---

# Codex Gemini Designer

## Operating Model

Use Codex as the main production agent. Codex owns task intake, repository inspection, implementation, file edits, validation, and final response. Use Gemini as a design collaborator only when the request is design-heavy or mixed design-plus-implementation.

Treat Gemini output as a design draft or reference, not production-ready code. After receiving Gemini output, Codex must adapt it to the local project conventions, accessibility expectations, responsive behavior, existing dependencies, and test workflow.

## Routing Rules

Keep work in Codex when the task is mainly:

- Programming, debugging, tests, build fixes, refactors, migrations, CLI work, data processing, or repository cleanup.
- Precise file edits, API integration, type/schema changes, deployment configuration, or validation.
- Any task where correctness, determinism, or existing codebase constraints matter more than visual exploration.

Ask Gemini when the task is mainly:

- UI/UX design direction, layout exploration, visual hierarchy, interaction patterns, or design critique.
- HTML prototype, landing page composition, dashboard layout, empty/loading/error state concepts, or information architecture.
- SVG icon concepts, illustration direction, color/typography suggestions, or copy polish.
- A mixed product/frontend request where design direction should come before Codex implementation.

For mixed tasks, follow this sequence:

1. Inspect the local project enough to understand constraints, existing UI framework, target files, and design system.
2. Write a compact Gemini brief with the user's goal, audience, constraints, existing stack, output format, and non-negotiables.
3. Run `scripts/ask_gemini.mjs` in the required mode.
4. Read the generated output and decide what to adopt.
5. Implement the final result in Codex, preserving project conventions and verifying behavior.

## Gemini Script

Use the bundled script from this skill directory:

```bash
node scripts/ask_gemini.mjs --task "<design brief>" --text
node scripts/ask_gemini.mjs --task "<design brief>" --html -o design.html
node scripts/ask_gemini.mjs --task "<design brief>" --svg -o icon.svg
```

Use `--task-file <path>` when the brief is long. Use `--dry-run` to inspect the prompt and resolved configuration without calling Gemini.

Output modes:

- `--text`: Markdown design advice, critique, copy, or implementation guidance.
- `--html`: Complete standalone HTML prototype. Codex should still adapt it before shipping.
- `--svg`: Inline SVG only. Codex should still review sizing, accessibility, and style consistency.

## Configuration

Configure the script with environment variables or a local `.env.local` file:

- `GEMINI_DESIGN_API_KEY`: Required API key.
- `GEMINI_DESIGN_MODEL`: Optional model name. Defaults to `gemini-2.5-pro`.
- `GEMINI_DESIGN_BASE_URL`: Optional API base URL. Defaults to the native Gemini API base.
- `GEMINI_DESIGN_API_STYLE`: Optional; use `native` or `openai`. Defaults to `native`.

For OpenAI-compatible Gemini endpoints, set:

```bash
GEMINI_DESIGN_API_STYLE=openai
GEMINI_DESIGN_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
```

Never print API keys in user-facing responses. If configuration is missing, explain the exact missing variable and continue with a manual design brief fallback if useful.

## Brief Template

When delegating to Gemini, use this structure:

```markdown
Task: <what the user wants>
Audience: <who will use it>
Context: <repo/app/product constraints discovered by Codex>
Design goal: <visual/UX outcome>
Output format: <Markdown, standalone HTML, or inline SVG>
Constraints:
- <existing framework/design system/assets>
- <must include / must avoid>
- <responsive/accessibility requirements>
Codex will handle:
- production implementation
- code cleanup
- testing and integration
```

Keep the brief specific and short. Do not ask Gemini to edit repository files directly. Ask for design output that Codex can review, adapt, and implement.
