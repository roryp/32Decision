// Run with a visible Playwright page and Motion32 on port 3232. Uses 5 individual and 10 live calls.
async function record(page, path = "motion32.webm") {
  const previous = page.viewportSize();
  const size = {width:1120,height:750};
  await page.setViewportSize(size);
  await page.goto("http://127.0.0.1:3232/",{waitUntil:"domcontentloaded"});
  const click = name=>page.getByRole("button",{name,exact:true}).click();
  const detail = page.getByRole("combobox",{name:"Active body parts"});
  const setUpdates = async count=>{
    await click("Settings");
    await page.getByRole("combobox",{name:"AI updates per run"}).selectOption(String(count));
    await click("Settings");
  };
  await page.getByRole("button",{name:"Start AI updates"}).waitFor();
  await page.evaluate(() => {
    if (document.visibilityState !== "visible") throw Error("Show the app first");
    const height = document.querySelector("main").getBoundingClientRect().height;
    document.body.style.zoom = Math.min(1,(innerHeight-6)/(height+80));
  });
  const timings = {};
  const requests = [];
  const capture = r=>{
    if (r.url().includes("/plan/")) requests.push(r);
  };
  await page.waitForTimeout(4000);
  await page.screencast.start({path,size});
  page.on("response",capture);
  try {
    await page.screencast.showActions();
    await page.screencast.showChapter("Pick a move. The preview is free.");
    await click("Run");
    await page.waitForTimeout(1800);
    await detail.selectOption("2");
    await page.screencast.showChapter("Two active parts: a robot run");
    await page.waitForTimeout(2200);
    await detail.selectOption("32");
    await page.waitForTimeout(2400);
    if (requests.length) throw Error("Preview requested AI scores");

    await setUpdates(1);
    await page.screencast.showChapter("Update once to score each active part");
    for (const move of ["Walk","Jump","Crouch","Reach","Run"]) {
      await click(move);
      const [response] = await Promise.all([
        page.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith(`/plan/${move}`),{timeout:45000}),
        click("Update once")
      ]);
      await page.getByRole("button",{name:"Update once"}).waitFor();
      const status = await page.textContent("#status");
      const time = status.match(/in (\d+) ms/);
      if (!response.ok() || !time || await page.textContent("#title") !== move ||
          await page.textContent("#origin") !== "AI updated") throw Error(`${move}: ${status}`);
      const {model,plan} = await response.json();
      const labels = await page.locator(".num").evaluateAll(nodes=>nodes.map(node=>node.title));
      if (model !== "microsoft-decision-1-1" || plan.length !== 32 || labels.length !== 32 ||
          plan.some((n,i)=>!Number.isInteger(n) || n<0 || n>100 || labels[i] !== `Peak effort: ${n}%`))
        throw Error(`${move}: heat map does not match the Decision API response`);
      timings[move] = Number(time[1]);
      await page.waitForTimeout(2700);
    }
    await setUpdates(10);
    await detail.selectOption("2");
    if (requests.length!==5 || await page.locator(".channel:not(.passive)").count()!==2)
      throw Error("Expected five updates and a two-part preview");
    await page.screencast.showChapter("Live scores · One column per update");
    await click("Start AI updates");
    for (const [completed,count] of [[1,"5"],[3,"10"],[5,"32"]]) {
      while (requests.length<5+completed) await page.waitForResponse(r=>r.url().endsWith("/plan/Run"));
      if (await page.locator("#limit").isEnabled()) throw Error("Updates ended before changing the active parts");
      await detail.selectOption(count);
    }
    await page.getByRole("button",{name:"Start AI updates"}).waitFor();
    const live = requests.slice(5);
    const replies = await Promise.all(live.map(r=>r.json()));
    const sizes = replies.map(r=>r.plan.length);
    if (live.length!==10 || ![2,5,10,32].every(n=>sizes.includes(n)) ||
        replies.some((r,i)=>r.model!=="microsoft-decision-1-1" ||
          sizes[i]!==Number(live[i].request().headers()["x-decisions"])) ||
        !await page.getByText("10 updates complete",{exact:false}).isVisible())
      throw Error(await page.textContent("#status"));
    await page.waitForTimeout(4200);
    return {timings,sizes};
  } finally {
    page.off("response",capture);
    await page.screencast.stop();
    await page.evaluate(()=>document.body.style.zoom="");
    if (previous) await page.setViewportSize(previous);
  }
}
