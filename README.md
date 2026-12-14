# Motion32

Pick a movement, choose how many body parts are active, and see how the
mannequin moves. Try **Run** with **2** active parts, then switch to **32**.
Previewing is free. **Start AI updates** asks AI to adjust the effort of
each colored part.

[![Motion32 walks, jumps, crouches, reaches and runs, then changes from a stiff two-region run to full 32-region control. Each live reply adds a heat-map column.](demo/motion32.webp)](demo/motion32.webm)

[Watch the 54-second video (WebM)](demo/motion32.webm) · [Playwright recording script (15 API calls)](demo/motion32.js)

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

## Try it

1. **Pick a move.** Walk, run, jump, crouch or reach. The preview starts immediately.
2. **Choose active body parts.** At 2, the runner swings stiff legs. At 5, the knees bend. At 10, the arms join in. At 32, the motion is smooth. Gray parts follow along without their own score.
3. **Start AI updates** when you want real scores. Each update uses one request and may use Copilot credits. The default is two updates. Change the move or active parts during a run to guide the next update.

**Settings** contains playback speed and the number of AI updates per run.
Choose **Once** for a single update, or 2, 5, 10 or 32 for repeated updates.
**Stop updates** or hide the tab to prevent further requests. An in-flight
request may still be billed and its result is discarded.

**Effort over time** shows the last four seconds of simulated motion.
**AI scores** shows one column per update, with the newest outlined.
**Change** is the difference from the previous score in percentage points.
Hover a row to highlight that body part. After a run you can switch charts
without using credits.

## How it works

One Copilot SDK [Decision API](https://blog.github.com/changelog/2026-12-12-decision-models-in-github-copilot-cli-and-sdk/)
request to **Microsoft Decision 1.1** (`microsoft-decision-1-1`) scores the
active parts. Repeated updates include the current movement, simulated mean
effort and speed. The app never creates a chat session.

The [planner](decision.js) converts each expected effort level (0 to 4)
to a percentage with `Math.round(score * 25)`. The browser animates the
result and samples effort at 20 Hz. The lower settings deliberately show 2,
5 or 10 poses per cycle instead of continuous animation. This is a visual
comparison, not a measurement of model speed or human physiology.

The SDK's model request handler keeps one HTTP connection per origin available
for up to 30 seconds between movements. The first request still starts the CLI,
and the service or a proxy can close an idle connection earlier. No background
pings or extra scoring requests are sent. Model HTTP requests use Node's TLS
settings and the `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` environment variables.

In a full-detail test with about 7.4 seconds between movements, the browser
measured **469 ms for Run** and **439 ms for Jump**, down from 1,326 ms and
1,343 ms before connection reuse. The first Walk took 2,795 ms including
CLI startup. These are individual measurements, not guaranteed response times.

## Architecture

![Motion32 sequence: the browser calls POST /plan/{move} with the X-Decisions count. Node.js asks Microsoft Decision 1.1 to score the selected regions, then returns the validated plan for local animation.](demo/motion32-sequence.png)

[Editable Excalidraw source](demo/motion32-sequence.excalidraw)

## Decision API benchmark

Only the opt-in [benchmark](benchmark.js) uses GPT. It compares the app's
full 32-decision `client.decisions.ask()` path with the former `session.sendAndWait()`
approach on `gpt-5.6-luna`, using the same Walk feedback for both.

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
validation. It includes the upstream API call but excludes CLI startup,
model discovery, the browser's localhost request and rendering.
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
