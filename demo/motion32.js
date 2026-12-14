// Run with a visible Playwright page and Motion32 on port 3232. Uses five Decision API calls.
async function record(page, path = "motion32.webm") {
  const previous = page.viewportSize();
  const size = {width:1120,height:750};
  await page.setViewportSize(size);
  await page.goto("http://127.0.0.1:3232/",{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Generate Walk",exact:true}).waitFor();
  await page.evaluate(() => {
    if (document.visibilityState !== "visible") throw Error("Show the app first");
    const height = document.querySelector("main").getBoundingClientRect().height;
    document.body.style.zoom = Math.min(1,(innerHeight-6)/height);
  });
  const timings = {};
  await page.screencast.start({path,size});
  try {
    await page.screencast.showActions();
    for (const move of ["Walk","Run","Jump","Crouch","Reach"]) {
      const name = move === "Walk" ? "Generate Walk" : move;
      const [response] = await Promise.all([
        page.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith(`/plan/${move}`),{timeout:45000}),
        page.getByRole("button",{name,exact:true}).click()
      ]);
      await page.locator("#generate:enabled").waitFor();
      const status = await page.textContent("#status");
      const time = status.match(/32 decisions in (\d+) ms/);
      if (!response.ok() || !time || await page.textContent("#title") !== move ||
          await page.textContent("#origin") !== "DECISION API") throw Error(`${move}: ${status}`);
      const {model,plan} = await response.json();
      const labels = await page.locator(".num").evaluateAll(nodes=>nodes.map(node=>node.title));
      if (model !== "microsoft-decision-1-1" || plan.length !== 32 || labels.length !== 32 ||
          plan.some((n,i)=>!Number.isInteger(n) || n<0 || n>100 || labels[i] !== `Peak plan: ${n}%`))
        throw Error(`${move}: heat map does not match the Decision API response`);
      timings[move] = Number(time[1]);
      await page.screencast.showChapter(`${move} · 32 decisions in ${time[1]} ms`);
      await page.waitForTimeout(4400);
    }
    return timings;
  } finally {
    await page.screencast.stop();
    await page.evaluate(()=>document.body.style.zoom="");
    if (previous) await page.setViewportSize(previous);
  }
}
