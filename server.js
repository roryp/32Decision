import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {CopilotClient} from "@github/copilot-sdk";
import {moves, parts, validate} from "./motion.js";

const client = new CopilotClient();
const model = process.env.COPILOT_MODEL || "gpt-5.6-luna";
const origin = "http://127.0.0.1:3232";
let session, activeRun, expiry;
async function closeSession() {
  clearTimeout(expiry);
  const previous = session;
  session = activeRun = undefined;
  await previous?.disconnect();
}

async function decide(move, run, effort, speed) {
  clearTimeout(expiry);
  if (!run || run !== activeRun) await closeSession();
  await client.start();
  session ??= await client.createSession({
    model, availableTools: [], onPermissionRequest: () => ({kind: "denied-by-rules"}),
    systemMessage: {mode:"replace", content:"You plan movement for an animated mannequin. Return JSON only."}
  });
  activeRun = run;
  const feedback = run ? `Current simulated mean effort ${effort}%, speed ${speed}x.
    Adapt the next cycles to this pace and load, balancing left and right.` : "";
  const answer = await session.sendAndWait({
    prompt: `${move}. ${feedback} Peak effort 0-100 integers in order: ${parts.join(", ")}.
      Return {"effort":[32 numbers]}.`,
    responseSchema: {
      type:"object", additionalProperties:false, required:["effort"],
      properties:{effort:{type:"array", items:{type:"integer",minimum:0,maximum:100},
        minItems:parts.length, maxItems:parts.length}}
    }
  }, 60000);
  return validate(JSON.parse(answer?.data.content ?? "null")?.effort);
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
  const { "x-run":run, "x-effort":effort, "x-speed":speed } = req.headers;
  if (run !== undefined && (!/^[a-f0-9-]{36}$/.test(run) ||
      !/^(100|[0-9]{1,2})$/.test(effort) || ![".25",".5","1","1.5"].includes(speed)))
    return res.writeHead(400).end("Invalid live feedback.");
  if (busy) return res.writeHead(409).end("A movement is already being planned.");
  busy = true;
  try {
    const plan = await decide(move, run, effort, speed);
    if (run) expiry = setTimeout(() => closeSession().catch(console.error), 30000);
    else await closeSession();
    res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify({model, plan}));
  } catch (error) {
    console.error(error);
    await closeSession().catch(console.error);
    res.writeHead(502).end("Copilot plan failed. Check CLI login, model and server log.");
  } finally {
    busy = false;
  }
}).listen(3232, "127.0.0.1", () => console.log(origin));
