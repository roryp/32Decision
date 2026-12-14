import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {createServer} from "node:http";
import {setTimeout as wait} from "node:timers/promises";
import {compare} from "./benchmark.js";
import {decisionPlan, ModelTransport, movementContext, scorePlan} from "./decision.js";
import {activeRegions, parts, preview, regionPlan} from "./motion.js";

test("model requests reuse the same socket across a pause between movements", async t=>{
  const noProxy = process.env.no_proxy;
  process.env.no_proxy = "127.0.0.1";
  t.after(()=>{
    if (noProxy === undefined) delete process.env.no_proxy;
    else process.env.no_proxy = noProxy;
  });

  const sockets = [];
  // Don't let a server-provided Keep-Alive timeout override the client's idle limit.
  const server = createServer({keepAliveTimeout:0}, (req,res)=>{
    sockets.push(req.socket);
    req.resume();
    res.end("ok");
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>server.close());

  const transport = new ModelTransport();
  const send = async ()=>{
    const request = new Request(`http://127.0.0.1:${server.address().port}`,{method:"POST",body:"Walk"});
    const response = await transport.sendRequest(request,{signal:request.signal});
    assert.equal(await response.text(),"ok");
  };
  await send();
  await wait(7350);
  await send();
  assert.equal(sockets.length,2);
  assert.ok(sockets[0] === sockets[1], "The second request opened a new connection.");
});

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

test("a reduced budget asks only for active regions and distinguishes zero effort from passive", async () => {
  const client = {decisions:{async ask({model,questions}) {
    assert.equal(questions.length,2);
    assert.match(questions[0].instructions,/L Upper arm/);
    assert.match(questions[1].instructions,/R Upper arm/);
    return {model,answers:questions.map(({name},i)=>({name,kind:"score",score:i*3}))};
  }}};
  const arms = activeRegions("Reach",2);
  const result = await decisionPlan(client,movementContext("Reach"),arms);
  assert.deepEqual(result.plan,[0,75]);
  const plan = regionPlan(arms,result.plan);
  assert.equal(plan[parts.indexOf("L Upper arm")],0);
  assert.equal(plan[parts.indexOf("R Upper arm")],75);
  assert.equal(plan[parts.indexOf("L Thigh")],null);
  assert.throws(()=>regionPlan(arms,[40]),/exactly 2/);
  assert.throws(()=>activeRegions("Walk",3),/Invalid/);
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
