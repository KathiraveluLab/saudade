# Saudade - SI Loop Engineering Prototype (GSoC 2027 Code Challenge)
Zero-dependency Node.js (20+) and HTML5 Canvas prototype exploring how Saudade can compile a short personal memory into a verified, playable 2.5D neighborhood game using a bounded Super Intelligence (SI) Loop (`Generate -> Verify -> Repair`).
Designed alongside `KathiraveluLab/memories` (separating declarative world specs from rendering, verification, and anti-trap invariants) and `KathiraveluLab/DREAMS` (trauma-informed emotional safety).
## Architecture
- `src/schema.js`: Versioned declarative world specification (`saudade.world.v1`) defining overworld grid, time-of-day atmosphere, enterable venues, doorways, and landmark interiors (host + collectible keepsake).
- `src/guardrail.js`:
  - Positive-Memory Guardrail: blocks violent, distressing, self-harm, or substance-relapse prompts and gently redirects creators toward uplifting memories ("their happy place").
  - Workshop Peer-Evaluation Guardrail: flags dismissive critiques and encourages appreciative, constructive portfolio feedback.
  - Compliance Check: ensures zero emoji characters across generated world text.
- `src/verifier.js`: Deterministic geometry verifier + Headless Playtest Bot that simulates a full playthrough via BFS, walking from spawn to every landmark doorway, entering each interior to reach both host and keepsake, and confirming anti-trap exit safety.
- `src/siLoop.js`: Bounded `Generate -> Verify -> Repair` control loop. Runs offline out of the box via a diagnostic-driven repair solver (`VENUE_OVERLAP`, `DOOR_BLOCKED`, `INTERIOR_HOST_UNREACHABLE`, `TEXT_UNSAFE`), and automatically uses live LLM generation when `GEMINI_API_KEY` or `GROQ_API_KEY` is set.
- `src/exporter.js`: Compiles any verified world into a single, zero-dependency, standalone `.html` Canvas game (with optional Web Audio chimes) ready for GitHub Pages. Refuses to export unverified worlds.
## Quick Start
Requires Node.js 20+:
    npm test
    npm start
Open `http://localhost:3001` in your browser to run the SI loop, explore with WASD/Arrows + `E`, test both guardrails, and click **Export Standalone HTML** to download a self-contained playable file.
### Optional Live LLM Mode
    $env:GEMINI_API_KEY="your-key-here"
    npm start