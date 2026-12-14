# Motion32

Motion32 uses **Microsoft Decision 1.1** (`microsoft-decision-1-1`) for every
generated movement and live update. One Copilot SDK [Decision API](https://blog.github.com/changelog/2026-12-12-decision-models-in-github-copilot-cli-and-sdk/)
call scores all 32 body regions. The app never creates a chat session.

[![Motion32 walks, runs, jumps, crouches and reaches alongside a live heat map of all 32 body regions.](demo/motion32.webp)](demo/motion32.webm)

[Watch the 44-second video (WebM)](demo/motion32.webm) · [Playwright recording script (five live calls)](demo/motion32.js)

## Run

Use Node.js 22.12+ and a signed-in GitHub Copilot CLI with Decision API
support (tested with 1.0.125). Run `npm ci`, then `npm start` and open
http://127.0.0.1:3232. Run `npm test` offline.

The app and benchmark look for `copilot.exe` on Windows or `copilot` elsewhere
on `PATH`. Set `COPILOT_CLI_PATH` or pass the executable path after `--` to
select another installation. The SDK's bundled runtime did not list decision
models in our tests. On Windows, for example:

```powershell
npm start -- (Get-Command copilot.exe).Source
```

## Generate and animate

The initial walk is a local preview. Click **Generate Walk** or a movement
to request one plan. Switching from local preview to **Microsoft Decision 1.1**
also requests the current movement. Each request may use Copilot credits.
The status shows the browser's round-trip time in milliseconds.
Failed requests leave the previous plan visible; check the terminal for details.

**Start live SDK** runs a bounded feedback loop for the current movement.
Choose 2, 5 or 10 requests (each may use credits). Each request sends the
current simulated mean effort and playback speed with the movement name.
Change speed during a request to influence the next one. Each validated reply
replaces all 32 peaks without resetting animation phase or graph history.
Stop or hide the tab to prevent further calls; an in-flight call can still
be billed and its result is discarded. Each call is independent. The SDK
does not run at animation frame rate.

Each score estimates peak effort on five levels from rest to maximum.
The [planner](decision.js) converts the expected level (0 to 4) to a percentage
with `Math.round(score * 25)` and validates all 32 values: eight core/head
regions and twelve regions on each side. JavaScript maps them to joint ranges and
applies local phase curves for the selected movement. The graph samples at
20 Hz during playback. Hover a current percentage to inspect its planned peak.
These are illustrative animation values, not measurements of human physiology.

## Architecture

![Motion32 sequence: the browser calls POST /plan/{move}. Node.js sends 32 score questions to Microsoft Decision 1.1 using client.decisions.ask(), converts the scores to percentages and returns the validated plan for local animation.](demo/motion32-sequence.png)

[Editable Excalidraw source](demo/motion32-sequence.excalidraw)

## Decision API benchmark

Only the opt-in [benchmark](benchmark.js) uses GPT. It compares the app's
`client.decisions.ask()` path with the former `session.sendAndWait()` approach
on `gpt-5.6-luna`, using the same Walk feedback for both.

![Two benchmark sequences: GPT creates a session and returns JSON. Microsoft Decision 1.1 answers 32 scoring questions without a session. Both paths validate the plan before stopping the timer.](demo/motion32-benchmark.png)

[Editable benchmark diagram](demo/motion32-benchmark.excalidraw)

### Walk timings

| Request (mean effort, speed) | GPT-5.6 Luna | Microsoft Decision 1.1 | Session / Decision |
|---|---:|---:|---:|
| First (39%, 1x) | 15,094.0 ms | 460.7 ms | 32.8x |
| Second (40%, 1.5x) | 5,558.0 ms | 511.5 ms | 10.9x |
| Third (39%, 0.5x) | 7,787.4 ms | 465.2 ms | 16.7x |
| **Mean** | **9,479.8 ms** | **479.1 ms** | **19.8x** |

The timer includes session creation on the first GPT call and stops after
validation. It excludes CLI startup, model discovery, HTTP and rendering.
With the GPT session already open, the two follow-ups averaged **6,673 ms**
versus **488 ms** for Decision (13.7x). Requests ran sequentially, alternating
which API went first within each pair.

This small run compares latency, not movement quality. GPT generated integer
percentages directly. Both paths validated all 32 values on every call.

### Reproduce

The benchmark checks both models are available before making **six live calls**
that may use Copilot credits:

```sh
npm run benchmark
```

Measured on 2026-12-14 on Windows with Node.js 26.13.0. Both paths used
`@microsoft/copilot-sdk` 2.0.8 and Copilot CLI 1.0.125.
