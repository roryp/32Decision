import test from "node:test";
import assert from "node:assert/strict";
import {compare} from "./benchmark.js";
import {decisionPlan, movementContext, scorePlan} from "./decision.js";
import {parts, preview} from "./motion.js";

test("score plans scale fractional levels and reject partial, refused or misordered answers", () => {
  const answers = parts.map((_,i)=>({kind:"score",name:`part${i}`,score:0}));
  answers[1].score = 1.5;
  answers[2].score = 4;
  assert.deepEqual(scorePlan(answers).slice(0,3),[0,38,100]);
  assert.throws(()=>scorePlan(answers.slice(1)),/32 decision answers/);
  for (const invalid of [{kind:"refused"},{name:"part1"},{score:4.001},{score:null}])
    assert.throws(()=>scorePlan([{...answers[0],...invalid},...answers.slice(1)]),/Head/);
});

test("one-shot and live movement plans use a single stateless Decision 1.1 call each", async () => {
  const calls = [];
  const client = {decisions:{async ask(request) {
    calls.push(request);
    return {model:request.model,answers:request.questions.map(({name},i)=>({name,kind:"score",score:i%5}))};
  }}};
  const first = await decisionPlan(client,movementContext("Jump"));
  assert.equal(first.model,"microsoft-decision-1-1");
  assert.deepEqual(first.plan,parts.map((_,i)=>i%5*25));
  await decisionPlan(client,movementContext("Run",{effort:0,speed:1.5}));
  assert.equal(calls.length,2);
  assert.match(calls[0].context.text,/Jump/);
  assert.doesNotMatch(calls[0].context.text,/mean effort/);
  assert.match(calls[1].context.text,/Run.*mean effort 0%, speed 1\.5x/);
  client.decisions.ask = async ()=>({model:"other"});
  await assert.rejects(decisionPlan(client,"Walk"),/Unexpected decision model/);
});

test("each pair shares feedback, batches all regions and reuses one session", async () => {
  const modelId = "gpt-5.6-luna", id = "microsoft-decision-1-1";
  const limits = {maxQuestions:32,minLevels:2,maxLevels:10};
  const prompts = [], contexts = [];
  let sessions = 0, disconnected = false;
  const rows = await compare({
    rpc:{models:{list:async()=>({models:[{id:modelId}],decisionModels:[{id,limits}]})}},
    decisions:{async ask({model,context,questions}) {
      assert.equal(model,id);
      assert.equal(questions.length,parts.length);
      contexts.push(context.text);
      return {model,answers:questions.map(({name,instructions},i)=>{
        assert.ok(instructions.includes(parts[i]));
        return {kind:"score",name,score:2};
      })};
    }},
    async createSession({model}) {
      assert.equal(model,modelId);
      sessions++;
      return {
        rpc:{model:{getCurrent:async()=>({modelId})}},
        async sendAndWait({prompt}) {
          prompts.push(prompt);
          return {data:{content:JSON.stringify({effort:preview})}};
        },
        async disconnect() { disconnected = true; }
      };
    }
  });
  assert.equal(sessions,1);
  assert.ok(disconnected);
  assert.equal(rows.length,3);
  assert.equal(prompts.length,3);
  assert.equal(contexts.length,3);
  assert.ok(prompts.every((prompt,i)=>prompt.startsWith(contexts[i])));
});
