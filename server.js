import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {CopilotClient} from "@github/copilot-sdk";
import {moves, parts, validate} from "./motion.js";

const client = new CopilotClient();
const model = process.env.COPILOT_MODEL || "gpt-5.6-luna";
const origin = "http://127.0.0.1:3232";
const responseSchema = {
  type: "object", additionalProperties: false, required: parts,
  properties: Object.fromEntries(parts.map(p => [p, {type:"integer", minimum:0, maximum:100}]))
};

async function decide(move) {
  await client.start();
  const session = await client.createSession({
    model, availableTools: [], onPermissionRequest: () => ({kind: "denied-by-rules"}),
    systemMessage: {mode:"replace", content:"You plan movement for an animated mannequin. Return JSON only."}
  });
  try {
    const answer = await session.sendAndWait({
      prompt: `Movement: ${move}. Assign peak effort for each body part over one cycle.
        Integer 0 (relaxed) to 100 (maximal). Use realistic relative loads, symmetric for bilateral actions.
        Return one flat JSON object with exactly these keys: ${parts.join(", ")}.`,
      responseSchema
    }, 60000);
    return validate(JSON.parse(answer?.data.content ?? "null"));
  } finally {
    await session.disconnect();
  }
}

let busy = false;
const files = new Map([["/", "index.html"], ["/motion.js", "motion.js"]]);
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const path = req.url.split("?")[0];
  if (req.method === "GET" && files.has(path)) {
    try {
      const body = await readFile(new URL(files.get(path), import.meta.url));
      res.writeHead(200, {"Content-Type": path === "/" ? "text/html; charset=utf-8" : "text/javascript"}).end(body);
    } catch (error) {
      console.error(error);
      res.writeHead(500).end("Could not load app");
    }
    return;
  }
  const move = req.url.split("/").at(-1);
  if (req.method !== "POST" || req.url !== `/plan/${move}` || !Object.hasOwn(moves, move))
    return res.writeHead(404).end();
  if (req.headers.origin !== origin || req.headers.host !== new URL(origin).host)
    return res.writeHead(403).end();
  if (busy) return res.writeHead(409).end("A movement is already being planned.");
  busy = true;
  try {
    const plan = await decide(move);
    res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify({model, plan}));
  } catch (error) {
    console.error(error);
    res.writeHead(502).end("Copilot plan failed. Check CLI login, model and server log.");
  } finally {
    busy = false;
  }
}).listen(3232, "127.0.0.1", () => console.log(origin));
