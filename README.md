# Motion32

[Watch the 43-second demo](demo/motion32.webm) · [Playwright recording script](demo/motion32.js)

Use Node.js 22.12+ and a signed-in GitHub Copilot CLI account. Run `npm ci`
then `npm start` and open http://127.0.0.1:3232. Run `npm test` offline.
If npm skips the optional Windows x64 runtime, run
`npm install --no-save @github/copilot-sdk-win32-x64@1.0.34`.

The initial walk is a local preview. Click **Generate Walk** or a movement
to request one plan via the GitHub Copilot SDK. Switching from local preview
back to Copilot also requests the current movement. Each request may use
Copilot credits. Set `COPILOT_MODEL` before starting to override `gpt-5.6-luna`.
Failed requests leave the previous plan visible; check the terminal for details.

**Start live SDK** runs a bounded feedback loop for the current movement.
Choose 2, 5 or 10 requests (each may use credits). Each request sends the
current simulated mean effort and playback speed to the same SDK session.
Change speed during a request to influence the next one. Each validated reply
replaces all 32 peaks without resetting animation phase or graph history.
Stop or hide the tab to prevent further calls; an in-flight call can still
be billed and its result is discarded. Idle live sessions disconnect after
30 seconds. The SDK does not run at animation frame rate.

The model returns 32 ordered peak effort percentages: eight core/head regions
and twelve regions on each side. JavaScript maps them to joint ranges and
applies local phase curves for the selected movement. The graph samples at
20 Hz during playback. Hover a current percentage to inspect its planned peak.
These are illustrative animation values, not measurements of human physiology.

## Architecture

![Motion32 sequence: the browser calls POST /plan/{move}. The Node.js server uses the GitHub Copilot SDK to request 32 effort values, validates them and returns the plan for local animation.](demo/motion32-sequence.png)

[Editable Excalidraw source](demo/motion32-sequence.excalidraw)

## Decision API benchmark

The app still uses the Session API. A separate [benchmark](benchmark.js)
compares `session.sendAndWait()` on `gpt-5.6-luna` with the Copilot SDK's
[`client.decisions.ask()`](https://blog.github.com/changelog/2026-12-12-decision-models-in-github-copilot-cli-and-sdk/)
on `microsoft-decision-1-1`. Each call produces one plan for all 32 regions.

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

This small run compares latency, not movement quality. GPT generated 32
integer percentages. Decision scored each region on five levels from rest to
maximum. The benchmark converts the expected level (0 to 4) to a percentage
with `Math.round(score * 25)`. Both paths validated all 32 values on every call.

### Reproduce

After `npm ci`, pass the full path to a signed-in Copilot CLI that lists both
models. The benchmark checks availability before making **six live calls**
that may use Copilot credits. On Windows PowerShell:

```powershell
npm run benchmark -- (Get-Command copilot.exe).Source
```

Measured on 2026-12-14 on Windows with Node.js 26.13.0. Both paths used
`@microsoft/copilot-sdk` 2.0.8 and Copilot CLI 1.0.125. The SDK's bundled
runtime did not list decision models here, so the benchmark uses the supplied
CLI without changing the app's SDK or runtime.
