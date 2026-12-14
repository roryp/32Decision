import {fileURLToPath} from "node:url";
import {CopilotClient, RuntimeConnection} from "@microsoft/copilot-sdk";
import {parts, validate} from "./motion.js";

const sessionModel = "gpt-5.6-luna";
const decisionModel = "microsoft-decision-1-1";
const levels = [
  {label:"Rest", description:"No effort (0%)"},
  {label:"Light", description:"Small stabilizing effort (25%)"},
  {label:"Moderate", description:"Moderate effort (50%)"},
  {label:"High", description:"Strong effort (75%)"},
  {label:"Maximum", description:"Full effort (100%)"}
];
const questions = parts.map((part,i)=>({
  kind:"score", name:`part${i}`, levels,
  instructions:`Rate the animated mannequin's peak effort for ${part} during one movement cycle.`
}));

export function scorePlan(answers) {
  if (!Array.isArray(answers) || answers.length !== parts.length)
    throw new Error(`Expected ${parts.length} decision answers.`);
  return validate(questions.map(({name},i)=>{
    const answer = answers[i];
    if (answer?.name !== name || answer.kind !== "score" || !Number.isFinite(answer.score) ||
        answer.score < 0 || answer.score > levels.length-1)
      throw new Error(`Missing, refused or invalid score for ${parts[i]}.`);
    // The SDK score is the expected zero-based level position, not a percentage.
    return Math.round(answer.score * 100 / (levels.length-1));
  }));
}

export async function compare(client) {
  const {models, decisionModels} = await client.rpc.models.list({});
  const limits = decisionModels?.find(m=>m.id === decisionModel)?.limits;
  if (!limits || limits.maxQuestions < questions.length ||
      limits.minLevels > levels.length || limits.maxLevels < levels.length)
    throw new Error(`${decisionModel} needs 32 score questions with five levels. Pass a Decision-enabled Copilot CLI path (tested with 1.0.125).`);
  if (!models.some(m=>m.id === sessionModel)) throw new Error(`${sessionModel} is unavailable.`);

  let session;
  const planners = {
    async decision(text) {
      const result = await client.decisions.ask({
        model:decisionModel, context:{kind:"text",text}, questions, timeoutMs:30000
      });
      if (result.model !== decisionModel) throw new Error(`Unexpected decision model: ${result.model}`);
      return scorePlan(result.answers);
    },
    async session(text) {
      session ??= await client.createSession({
        model:sessionModel, tools:{availableTools:[]},
        permissions:{onRequest:()=>({kind:"denied-by-rules"})},
        systemMessage:{mode:"replace",content:"You plan movement for an animated mannequin. Return JSON only."}
      });
      const answer = await session.sendAndWait({
        prompt:`${text} Peak effort 0-100 integers in order: ${parts.join(", ")}. Return {"effort":[32 numbers]}.`,
        responseSchema:{
          type:"object", additionalProperties:false, required:["effort"],
          properties:{effort:{type:"array", items:{type:"integer",minimum:0,maximum:100},
            minItems:parts.length, maxItems:parts.length}}
        }
      }, 60000);
      if (!answer) throw new Error("Session returned no plan.");
      return validate(JSON.parse(answer.data.content).effort);
    }
  };

  const rows = [];
  try {
    for (const [effort,speed] of [[39,1],[40,1.5],[39,0.5]]) {
      const text = `Walk. Current simulated mean effort ${effort}%, speed ${speed}x. Adapt the next cycles to this pace and load, balancing left and right.`;
      const row = {request:rows.length+1,effort,speed};
      for (const api of rows.length % 2 ? ["session","decision"] : ["decision","session"]) {
        const start = performance.now();
        await planners[api](text);
        row[`${api}Ms`] = performance.now()-start;
      }
      const {modelId} = await session.rpc.model.getCurrent();
      if (modelId !== sessionModel) throw new Error(`Unexpected session model: ${modelId}`);
      rows.push(row);
    }
    return rows;
  } finally {
    await session?.disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const client = new CopilotClient({
    mode:"coding-agent", runtime:RuntimeConnection.forSpawnedStdio({path:process.argv[2]})
  });
  try {
    await client.start();
    console.log(`Copilot CLI ${(await client.getStatus()).version}: ${sessionModel} vs ${decisionModel}`);
    const rows = await compare(client);
    console.table(rows.map(({request,effort,speed,sessionMs,decisionMs})=>({
      request, effort, speed, sessionMs:sessionMs.toFixed(1), decisionMs:decisionMs.toFixed(1),
      speedup:(sessionMs/decisionMs).toFixed(2)
    })));
  } finally {
    const errors = await client.stop();
    if (errors.length) throw new AggregateError(errors,"Failed to stop the benchmark runtime.");
  }
}
