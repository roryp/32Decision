import {existsSync} from "node:fs";
import {delimiter, isAbsolute, join} from "node:path";
import {CopilotClient, CopilotRequestHandler, RuntimeConnection} from "@microsoft/copilot-sdk";
import {EnvHttpProxyAgent} from "undici";
import {allRegions, parts, validate} from "./motion.js";

export const decisionModel = "microsoft-decision-1-1";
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

export class ModelTransport extends CopilotRequestHandler {
  // Keep the model connection across pauses between movements, not just the localhost connection.
  #dispatcher = new EnvHttpProxyAgent({
    connections:1, keepAliveTimeout:30000, keepAliveMaxTimeout:30000
  });

  sendRequest(request, {signal}) {
    return fetch(request,{dispatcher:this.#dispatcher,signal});
  }
}

export function createClient(path = process.env.COPILOT_CLI_PATH) {
  // The SDK needs a full path; its bundled runtime predates the Decision API rollout.
  const executable = process.platform === "win32" ? "copilot.exe" : "copilot";
  const cli = path || process.env.PATH?.split(delimiter).filter(isAbsolute)
    .map(dir=>join(dir,executable)).find(existsSync);
  return new CopilotClient({
    mode:"coding-agent", runtime:RuntimeConnection.forSpawnedStdio({path:cli}),
    models:{requestHandler:new ModelTransport()}
  });
}

export function checkDecisionModel(models) {
  const limits = models?.find(m=>m.id === decisionModel)?.limits;
  if (!limits || limits.maxQuestions < questions.length ||
      limits.minLevels > levels.length || limits.maxLevels < levels.length)
    throw new Error(`${decisionModel} needs 32 score questions with five levels. Pass a Decision-enabled Copilot CLI path (tested with 1.0.125).`);
}

export function movementContext(move, feedback) {
  if (!feedback) return `${move}. Balance left and right for a natural movement cycle.`;
  return `${move}. Current simulated mean effort ${feedback.effort}%, speed ${feedback.speed}x. Adapt the next cycles to this pace and load, balancing left and right.`;
}

export function scorePlan(answers, regions = allRegions) {
  if (!Array.isArray(answers) || answers.length !== regions.length)
    throw new Error(`Expected ${regions.length} decision answers.`);
  return validate(regions.map((region,i)=>{
    const answer = answers[i];
    if (answer?.name !== questions[region].name || answer.kind !== "score" || !Number.isFinite(answer.score) ||
        answer.score < 0 || answer.score > levels.length-1)
      throw new Error(`Missing, refused or invalid score for ${parts[region]}.`);
    // The SDK score is the expected zero-based level position, not a percentage.
    return Math.round(answer.score * 100 / (levels.length-1));
  }),regions.length);
}

export async function decisionPlan(client, text, regions = allRegions) {
  const {model, answers} = await client.decisions.ask({
    model:decisionModel, context:{kind:"text",text}, questions:regions.map(i=>questions[i]), timeoutMs:30000
  });
  if (model !== decisionModel) throw new Error(`Unexpected decision model: ${model}`);
  return {model, plan:scorePlan(answers,regions)};
}
