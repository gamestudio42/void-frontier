import { expect, test } from '@playwright/test';
import type { Game } from '../apps/game/src/game.ts';

test('the fleet lesson completes when its panel pauses the game', async ({ page }) => {
  await page.goto('/?quality=low');
  await page.getByTestId('start').click();
  await page.evaluate(() => {
    const game = (window as unknown as { voidFrontier: { tutorialStep: number; launchUntilTick: number; publish(): void } }).voidFrontier;
    game.tutorialStep = 12;
    game.launchUntilTick = -1;
    game.publish();
  });
  await page.keyboard.press('o');
  await expect(page.getByTestId('fleet-panel')).toBeVisible();
  await expect(page.getByTestId('tutorial')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { voidFrontier: Game }).voidFrontier.sim.world.hostilesHeld)).toBe(false);
});

test('pause blocks undocking and offers a photo without flight instruments', async ({ page }) => {
  await page.goto('/?quality=low');
  await expect(page.getByTestId('open-photo')).toHaveCount(0);
  await page.getByTestId('tutorial-toggle').uncheck();
  await page.getByTestId('start').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('f');
  await page.evaluate(() => (window as unknown as { voidFrontier: Game }).voidFrontier.flightInput.tap('dock'));
  expect(await page.evaluate(() => {
    const game = (window as unknown as { voidFrontier: Game }).voidFrontier;
    return game.sim.world.ships.get(game.sim.playerId)!.docked;
  })).not.toBeNull();
  await page.getByTestId('open-photo').click();
  await expect(page.getByTestId('photo-mode')).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const game = (window as unknown as { voidFrontier: { renderer: { overlay: { root: { visible: boolean } } } } }).voidFrontier;
    return game.renderer.overlay.root.visible;
  })).toBe(false);
});

test('saving after death applies insurance and keeps the live wingman state', async ({ page }) => {
  await page.goto('/?quality=low');
  await page.getByTestId('tutorial-toggle').uncheck();
  await page.getByTestId('start').click();
  await page.keyboard.press('Escape');
  const result = await page.evaluate(async () => {
    const game = (window as unknown as { voidFrontier: Game }).voidFrontier;
    const sim = game.sim;
    sim.world.credits = 100000;
    sim.step();
    const bought = sim.buyShip('kestrel');
    if (!bought.ok) throw new Error(bought.reason);
    const pilot = sim.crewOffers()[0];
    sim.hirePilot(pilot.id);
    sim.assignPilot(pilot.id, bought.id);
    sim.setOrder(bought.id, { kind: 'wingman' });
    sim.undock(sim.playerId);
    sim.run(2);
    const owned = sim.fleet.ships.find(s => s.id === bought.id)!;
    const wing = sim.world.ships.get(owned.run!.shipId!)!;
    wing.cargo.set('iron_ore', 7);
    wing.fuel = 123;
    wing.hull = 321;
    const player = sim.world.ships.get(sim.playerId)!;
    player.destroyed = true;
    player.hull = 0;
    const credits = sim.world.credits;
    await game.saveTo('slot1');
    return { cargo: owned.state.cargo, fuel: owned.state.fuel, hull: owned.state.hull,
      alive: !game.sim.world.ships.get(game.sim.playerId)!.destroyed,
      credits: game.sim.world.credits, expectedCredits: Math.floor(credits * 0.9), deaths: game.sim.campaign!.stats.deaths };
  });
  expect(result).toMatchObject({ cargo: [['iron_ore', 7]], fuel: 123, hull: 321, alive: true, deaths: 1 });
  expect(result.credits).toBe(result.expectedCredits);
});

test('a recovered database does not hide a newer fallback save', async ({ page }) => {
  await page.goto('/?quality=low');
  await page.getByTestId('start').waitFor();
  const result = await page.evaluate(async () => {
    const path = '/src/saves.ts';
    const { saveStore } = await import(/* @vite-ignore */ path);
    const game = (window as unknown as { voidFrontier: Game }).voidFrontier;
    const record = { slot: 'slot3', savedAt: 1000, playtime: 0, credits: 100, file: game.exportCurrent() };
    await saveStore.put(record);
    const open = indexedDB.open;
    try {
      indexedDB.open = () => { throw new Error('Simulated temporary failure'); };
      await saveStore.put({ ...record, savedAt: 2000, credits: 200 });
    } finally { indexedDB.open = open; }
    const recovered = await saveStore.get('slot3');
    await saveStore.put({ ...record, savedAt: 3000, credits: 300 });
    return { recovered: recovered.credits, latest: (await saveStore.get('slot3')).credits, fallback: localStorage.getItem('void-frontier.save.slot3') };
  });
  expect(result).toEqual({ recovered: 200, latest: 300, fallback: null });
});
