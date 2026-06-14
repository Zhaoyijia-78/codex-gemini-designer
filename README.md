# Codex Gemini Designer

Route design-heavy UI, UX, HTML prototype, SVG icon, visual critique, and copy-polish work from Codex to Gemini while keeping Codex responsible for implementation and final delivery.

## What It Does

- Codex stays the main production agent.
- Gemini is used as a design collaborator for visual direction, layout exploration, HTML prototypes, SVG concepts, and copy polish.
- Gemini output is treated as a draft; Codex still adapts it to the real project, accessibility needs, responsive behavior, and tests.

## Install

Copy this folder into your Codex skills directory:

```powershell
Copy-Item -Recurse . "$env:USERPROFILE\.codex\skills\codex-gemini-designer"
```

Then create `.env.local` inside the installed skill folder:

```env
GEMINI_DESIGN_API_KEY=your_api_key_here
GEMINI_DESIGN_API_STYLE=openai
GEMINI_DESIGN_BASE_URL=https://aihubmix.com/v1
GEMINI_DESIGN_MODEL=gemini-3.5-flash
```

Do not commit `.env.local`.

## Usage

Ask Codex explicitly:

```text
Use $codex-gemini-designer to design a clean, premium dashboard page, then implement it.
```

Or ask a design-heavy task naturally:

```text
Help me make this page feel more polished and premium.
```

## Script

```bash
node scripts/ask_gemini.mjs --task "<design brief>" --text
node scripts/ask_gemini.mjs --task "<design brief>" --html -o design.html
node scripts/ask_gemini.mjs --task "<design brief>" --svg -o icon.svg
```

Use `--dry-run` to inspect the generated prompt and resolved configuration without making an API call.
