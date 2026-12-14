import {fileURLToPath} from "node:url";
import {checkDecisionModel, createClient, decisionModel, decisionPlan, movementContext} from "./decision.js";
import {parts, validate} from "./motion.js";

const sessionModel = "gpt-5.6-luna";

export async function compare(client) {
  const {models, decisionModels} = await client.rpc.models.list({});
  checkDecisionModel(decisionModels);
  if (!models.some(m=>m.id === sessionModel)) throw new Error(`${sessionModel} is unavailable.`);

  let session;
  const planners = {
    decision:text=>decisionPlan(client,text),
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
      const text = movementContext("Walk",{effort,speed});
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
  const client = createClient(process.argv[2]);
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
