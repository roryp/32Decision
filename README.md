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

The model returns 32 named peak effort percentages: eight core/head regions
and twelve regions on each side. JavaScript maps them to joint ranges and
applies local phase curves for the selected movement. The graph samples at
20 Hz during playback. Hover a current percentage to inspect its planned peak.
These are illustrative animation values, not measurements of human physiology.
