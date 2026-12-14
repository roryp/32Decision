import test from "node:test";
import assert from "node:assert/strict";
import {moves, parts, pose, preview, validate} from "./motion.js";

test("preserve model order and reject truncated, extra or invalid compact responses", () => {
  const plan = Array.from({length:32},(_,i)=>i);
  assert.deepEqual(validate(plan),plan);
  for (const value of [undefined, -1, 101, 5.5, "10"]) {
    assert.throws(()=>validate([value,...plan.slice(1)]));
  }
  for (const invalid of [null, {}, plan.slice(1), [...plan,1]]) assert.throws(()=>validate(invalid));
});

test("movement cycles stay in frame and effort stays within each plan", () => {
  for (const move of Object.keys(moves)) {
    for (const plan of [preview, preview.map(()=>100), preview.map(()=>0)]) {
      for (let i=0; i<120; i++) {
        const f = pose(move,i*Math.PI/60,plan);
        assert.equal(f.effort.length,32);
        assert.ok(f.effort.every((v,j)=>v>=0 && v<=plan[j]));
        assert.ok(f.head.y+f.offset>=32);
        for (const side of f.sides) {
          assert.ok(side.hand.y+f.offset>=8);
          assert.ok(side.toe.y+f.offset<=427.001);
        }
      }
    }
  }
});

test("knee effort affects pose, crouch lowers hips and jump unloads legs in flight", () => {
  const low = pose("Crouch",Math.PI,preview);
  const altered = preview.slice();
  altered[parts.indexOf("L Knee")] = 0;
  assert.notDeepEqual(low.sides[0].ankle,pose("Crouch",Math.PI,altered).sides[0].ankle);
  assert.ok(low.offset>pose("Crouch",0,preview).offset+50);
  const air = pose("Jump",1.5*Math.PI,preview);
  assert.ok(air.height>60);
  assert.ok(air.effort[16]<pose("Jump",Math.PI/2,preview).effort[16]);
});
