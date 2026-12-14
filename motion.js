const limbs = ["Shoulder", "Upper arm", "Elbow", "Forearm", "Wrist", "Hand",
  "Hip", "Thigh", "Knee", "Calf", "Ankle", "Foot"];
export const parts = ["Head", "Neck", "Chest", "Upper back", "Abs", "Lower back", "Pelvis", "Glutes",
  ...limbs.map(name => `L ${name}`), ...limbs.map(name => `R ${name}`)];
export const moves = { Walk: 0.88, Run: 1.45, Jump: 0.66, Crouch: 0.36, Reach: 0.4 };

export const decisionCounts = [2,5,10,parts.length];
export const allRegions = parts.map((_,i)=>i);
const legs = ["L Thigh","R Thigh","L Knee","R Knee","Pelvis"];
const arms = ["L Upper arm","R Upper arm","L Elbow","R Elbow","Chest"];
const strideOrder = [...legs,...arms];
const reachOrder = [...arms,"L Forearm","R Forearm","L Hand","R Hand","Upper back"];

export function activeRegions(move,count) {
  if (!Object.hasOwn(moves,move) || !decisionCounts.includes(count))
    throw new Error("Invalid movement or decision count.");
  if (count===parts.length) return allRegions;
  const order = move==="Reach" ? reachOrder : strideOrder;
  return order.slice(0,count).map(name=>parts.indexOf(name));
}

export function validate(plan, count = parts.length) {
  if (!Array.isArray(plan) || plan.length !== count ||
      plan.some(v => !Number.isInteger(v) || v < 0 || v > 100)) {
    throw new Error(`Expected exactly ${count} effort values from 0 to 100.`);
  }
  return plan;
}

export function regionPlan(regions, scores) {
  validate(scores,regions.length);
  const plan = Array(parts.length).fill(null);
  regions.forEach((region,i)=>plan[region]=scores[i]);
  return plan;
}

export const preview = [25, 35, 43, 46, 60, 55, 72, 77,
  ...Array(2).fill([62, 66, 46, 42, 25, 24, 84, 91, 85, 88, 75, 78]).flat()];

// Angles are measured from vertical. Ground the lowest foot before applying flight.
export function pose(move, phase, plan) {
  const run = move === "Run", jump = move === "Jump", reach = move === "Reach";
  const gait = run || move === "Walk";
  const count = plan.reduce((n,v)=>v===null ? n : n+1,0);
  if (count<parts.length) {
    // Sample opposite stride extremes at two decisions rather than two identical mid-strides.
    const step = 2*Math.PI/count;
    const offset = count===2 && (gait || jump) ? .5 : 0;
    phase = (Math.floor(phase/step)+offset)*step;
  }
  const wave = Math.sin(phase), pulse = (1 - Math.cos(phase)) / 2;
  const squat = move === "Crouch" ? pulse : jump ? Math.max(0, wave) ** 2 : 0;
  const flight = jump ? Math.max(0, -wave) : 0;
  const lift = reach ? pulse : flight;
  const active = i => plan[i]!==null;
  const gain = i => active(i) ? 0.82 + plan[i] / 300 : 1;
  const effort = plan.map((v, i) => {
    if (v===null) return null;
    const side = i < 20 ? 1 : -1;
    const limb = (i - 8) % 12;
    const arm = i >= 8 && limb < 6;
    let rhythm;
    if (gait) {
      rhythm = i < 8 ? Math.cos(2 * phase + i * .42) : side * Math.sin(phase + limb * .46);
    } else if (jump) {
      // Legs load during compression and push-off, arms swing during ascent.
      const load = arm ? flight : i < 8 ? Math.max(squat, flight * .8) :
        Math.max(squat, Math.cos(phase + (limb - 6) * .09) ** 4);
      rhythm = 2 * load - 1;
    } else {
      const lag = i < 8 ? i * .06 : limb * .08;
      rhythm = -Math.cos(phase - lag);
    }
    return Math.round(v * (.65 + .35 * rhythm));
  });
  const lean = active(5) ? ((run ? .28 : .09) + squat * .48 - lift * .11) * gain(5) : 0;
  const twist = gait && active(6) ? wave * 10 * gain(6) : 0;
  const hip = {x: 185 - squat * 35 * gain(7), y: 0};
  function extend(p, length, angle) {
    return {x: p.x + length * Math.sin(angle), y: p.y + length * Math.cos(angle)};
  }
  const waist = extend(hip, -39, -lean * gain(4));
  const chest = extend(waist, -54, -lean * gain(3));
  const neck = extend(chest, -19, -lean * gain(1));
  const head = extend(neck, -24, -.16 * gain(0));
  const sides = [8, 20].map((i, n) => {
    const sign = n ? 1 : -1;
    const swing = gait ? wave * sign : 0;
    const flex = gait ? Math.max(0, sign * Math.cos(phase)) : 0;
    const root = {x: hip.x + sign * (10 + twist), y: 0};
    const bend = (swing * (run ? .66 : .42) + squat * 1.08 + flight * .45 +
      flex * (run ? .57 : .23)) * (gain(i+7) + gain(i+6)) / 2;
    const knee = extend(root, 79, bend);
    const shin = active(i+8) ? bend - (.09 + squat * 1.96 + flex * (run ? 1.88 : .83) + flight * .84) * gain(i+8) : bend;
    const ankle = extend(knee, 76, shin * gain(i+9));
    const heel = extend(ankle, 11, shin * .35 * gain(i+10));
    const toe = extend(heel, 30, Math.PI/2 - (active(i+11) ? flex * .6 * gain(i+11) : 0));
    const shoulder = {x: chest.x + sign * (23 - twist * gain(2)), y: chest.y - lift * 10 * gain(i)};
    const arm = active(i+1) ? (-swing * (run ? .97 : .56) - (run ? .57 : .18) +
      squat * 1.34 + lift * (jump ? 1.58 : 2.93)) * gain(i+1) : 0;
    const elbow = extend(shoulder, 59, arm);
    const fore = active(i+2) ? arm + ((run ? 1.42 : .44) - lift * .26) * gain(i+2) : arm;
    const wrist = extend(elbow, 52, fore * gain(i+3));
    const palm = extend(wrist, 10, fore * gain(i+4));
    const hand = extend(palm, 17, fore * gain(i+5));
    return {i, root, knee, ankle, heel, toe, shoulder, elbow, wrist, palm, hand};
  });
  const height = flight * 84 * gain(7) + (run ? 14 * wave ** 4 : 0);
  const floor = Math.max(...sides.flatMap(s => [s.heel.y, s.toe.y]));
  return {effort, sides, hip, waist, chest, neck, head, height, offset: 427 - floor - height};
}
