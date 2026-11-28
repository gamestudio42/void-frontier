import { describe, expect, it } from "vitest";
import { OUTPOST_ALPHA } from "@void-frontier/content";
import { Simulation, readTelemetry } from "@void-frontier/simulation";
import { TUTORIAL, type TutorialContext } from "../src/tutorial.ts";

/** The ship out of the bay after the launch: about 30 m/s, coasting, nothing burning. */
function afterLaunch() {
  const sim = Simulation.fromSector(OUTPOST_ALPHA, undefined, {
    startDocked: true,
  });
  sim.setFlightMode(sim.playerId, "assisted");
  sim.undock(sim.playerId);
  for (let i = 0; i < 60 * 3.5; i++) {
    sim.setCommand(sim.playerId, { thrust: 0.45 });
    sim.step();
  }
  sim.setCommand(sim.playerId, {});
  sim.step();
  return sim;
}

const context = (sim: Simulation): TutorialContext => ({
  telemetry: readTelemetry(sim.world, sim.playerId)!,
  events: [],
  playerId: sim.playerId,
  stepTime: 0,
  fleetOpen: false,
  braking: false,
  start: { heading: 0, credits: 0 },
});

describe("the first lesson", () => {
  const thrust = TUTORIAL.find((step) => step.id === "thrust")!;

  it("does not count the speed the launch leaves behind", () => {
    const sim = afterLaunch();
    const ctx = context(sim);
    expect(ctx.telemetry.speed).toBeGreaterThan(20);
    expect(thrust.done(ctx)).toBe(false);
  });

  it("counts once the player burns the main engine past 20 m/s", () => {
    const sim = afterLaunch();
    sim.setCommand(sim.playerId, { thrust: 1 });
    sim.step();
    expect(thrust.done(context(sim))).toBe(true);
  });
});
