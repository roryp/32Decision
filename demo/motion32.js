// Run with a visible Playwright page at http://127.0.0.1:3232/. Uses one Copilot request.
async function record(page, path = "motion32.webm") {
  const size = await page.evaluate(() => {
    if (document.visibilityState !== "visible") throw Error("Show the app first");
    document.body.style.zoom = Math.min(1, innerHeight / 780, innerWidth / 1060);
    return {width: innerWidth & ~1, height: innerHeight & ~1};
  });
  const source = page.getByRole("combobox",{name:"Decision source"});
  await source.selectOption({label:"Local preview"});
  const move = async name => {
    await page.getByRole("button",{name,exact:true}).click();
    if (await page.textContent("#title") !== name || await page.locator(".num").count() !== 32) throw Error(name);
    await page.waitForTimeout(4000);
  };
  await move("Walk");
  await page.screencast.start({path,size});
  try {
    await page.screencast.showActions();
    await page.screencast.showChapter("32 body parts · Live effort");
    await page.waitForTimeout(2300);
    for (const name of ["Jump","Crouch","Reach","Run"]) await move(name);
    await page.screencast.showChapter("Run · One Copilot SDK request");
    await source.selectOption({label:"Copilot SDK"});
    await page.locator("#generate:enabled").waitFor({timeout:27000});
    if (await page.textContent("#origin") !== "COPILOT SDK") throw Error(await page.textContent("#status"));
    await page.waitForTimeout(5200);
    return await page.textContent("#status");
  } finally {
    await page.screencast.stop();
    await page.evaluate(()=>document.body.style.zoom="");
  }
}
