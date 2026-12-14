import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {decisionErrorKind} from "@microsoft/copilot-sdk";
import {createClient, decisionPlan, movementContext} from "./decision.js";
import {activeRegions, decisionCounts, moves, parts} from "./motion.js";

const client = createClient(process.argv[2]);
const origin = "http://127.0.0.1:3232";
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
  const requested = req.headers["x-decisions"] ?? String(parts.length);
  const count = decisionCounts.find(n=>String(n)===requested);
  if (!count) return res.writeHead(400).end("Invalid decision count.");
  const { "x-run":run, "x-effort":effort, "x-speed":speed } = req.headers;
  if (run !== undefined && (!/^[a-f0-9-]{36}$/.test(run) ||
      !/^(100|[0-9]{1,2})$/.test(effort) || ![".25",".5","1","1.5"].includes(speed)))
    return res.writeHead(400).end("Invalid live feedback.");
  if (busy) return res.writeHead(409).end("A movement is already being planned.");
  busy = true;
  try {
    await client.start();
    const text = movementContext(move, run ? {effort,speed} : undefined);
    const result = await decisionPlan(client,text,activeRegions(move,count));
    res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify(result));
  } catch (error) {
    console.error(error);
    const kind = decisionErrorKind(error);
    res.writeHead(502).end(`Decision API failed${kind ? ` (${kind})` : ""}. Check Copilot CLI version, login and server log.`);
  } finally {
    busy = false;
  }
}).listen(3232, "127.0.0.1", () => console.log(origin));
