import { CAMPAIGN, CREW_RULES, MINING_RULES, OUTPOST_ALPHA, TUTORIAL_RULES, STATION_PLACEMENTS, getFaction, getSector, type AbilityKind } from '@void-frontier/content';
import { FIXED_DT, FixedStepper, type Vec2 } from '@void-frontier/kernel';
import { getUpgrade, getWeapon, weaponGroup } from '@void-frontier/content';
import { CAREER_RULES } from '@void-frontier/content';
import { Simulation, stowFleet, WEAPON_RESALE, abilityBlock, abilityStatus, upgradeFit, boardDisabled, boardingStatus, campaignStep, campaignTarget, fleetEntities, hireFee, isParkedAt, orderProblem, payroll, shipValue, shipyardOffers, type FleetOrder, slotUsage, applySectorSnapshot, captureSector, gateStatus, gravityAt, jump, markDiscovered, nextGate, dockedStationKey, type SectorSnapshot, decodeSave, encodeSave, restore, serialize, carryBoard, contractProgress, payout, dockingStatus, bayEntryPoint, type CruiseOrder, installUpgrades, hostilesNear, nearestObstacle, sensorRange, readTarget, readTelemetry, serviceCost, unitPrice, type DockRefusal, inShadow, getBoss, type SimEvent } from '@void-frontier/simulation';
import { SpaceRenderer, type PhotoCamera, type Quality } from '@void-frontier/view3d';
import { AudioEngine } from './audio.ts';
import { DEFAULT_BINDINGS, InputController } from './input.ts';
import { saveStore, type SlotId } from './saves.ts';
import type { Settings } from './settings.ts';
import { TUTORIAL } from './tutorial.ts';
import { TipCoach, type TipHistory } from './tips.ts';
import { padVerb } from './verbs.ts';
import { drawRadar } from './radar.ts';
import { drawTargeting } from './targeting.ts';
import type { DeathCause, HudState, HudStore } from './store.ts';
import { Radio } from './radio.ts';

/** When the docking checklist counts as an approach (metres, m/s, degrees). Presentation only. */
const APPROACH = { near: 60, corridorLength: 400, corridorWidth: 60, facingAngle: 45, closingSpeed: 2, closingRange: 250 };

/** How close the cruise autopilot stops to each kind of destination, in metres. */
const CRUISE_STOP = { bayEntry: 180, station: 20, gate: 25, waypoint: 60 };
/** Degrees either side of the cursor's bearing a destination may lie and still be picked. */
const CRUISE_PICK_DEGREES = 25;
/** The cruise gives up when it has not closed this many metres in this many seconds. */
const CRUISE_PROGRESS = { metres: 50, seconds: 20 };
/** Metres within which a pirate hunting the player drops the cruise. */
const CRUISE_CONTACT_RANGE = 1500;

/** Share of the shorter screen side the right stick reaches from the ship when aiming. */
const PAD_AIM_REACH = 0.3;

/** Metres inside which a hostile is selected without pressing Tab. */
const AUTO_LOCK_RANGE = 700;
/**
 * When the player destroys a ship, the picture holds for a beat and then runs slow for a
 * moment (seconds of wall time; `scale` is game time per wall second). Presentation only:
 * the simulation takes the same steps, just later.
 */
const KILL_BEAT = { freeze: 0.06, slow: 0.28, scale: 0.35 };
const HUD_INTERVAL = 0.1;
/** Where the count of each contextual tip shown is kept between sessions. */
const TIPS_KEY = 'void-frontier.tips';
/** The main engine share the launch pushes the ship out of the bay with. */
const LAUNCH_THRUST = 0.45;

function loadTipHistory(): TipHistory {
  try {
    return JSON.parse(localStorage.getItem(TIPS_KEY) ?? '{}') as TipHistory;
  } catch {
    return {};
  }
}
const QUALITIES: Quality[] = ['high', 'medium', 'low'];

/** Owns the frame loop: input → fixed simulation steps → effects → interpolated render → HUD. */
export class Game {
  sim = Simulation.fromSector(OUTPOST_ALPHA);
  private renderer: SpaceRenderer;
  private readonly input: InputController;
  private readonly stepper = new FixedStepper({ dt: FIXED_DT, maxFrameTime: 0.25, maxStepsPerFrame: 8 });
  private readonly resizeObserver: ResizeObserver;
  private radar: HTMLCanvasElement | null = null;
  private overlay: HTMLCanvasElement | null = null;
  private target: number | null = null;
  private aimedSystem: 'engines' | 'reactor' | 'shieldGenerator' | 'sensors' | null = null;
  private hitFlash = 0;
  private jettisonArmedAt = -10;
  private gains = new Map<string, { units: number; at: number }>();
  private notices: { text: string; kind: 'completed' | 'failed' | 'abandoned'; reward: number; at: number; id: number }[] = [];
  private dockRefused: { refusals: DockRefusal[]; at: number } | null = null;
  private frameHandle = 0;
  private lastTime = 0;
  private clock = 0;
  private hudTimer = 0;
  private readonly radio = new Radio();
  private radioEnabled = true;
  /** Photo mode's free camera, or null in normal play. */
  private photo: PhotoCamera | null = null;
  private shotPending = false;
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 0;
  private stepsThisWindow = 0;
  private droppedTotal = 0;
  private hits = 0;
  private aim: Vec2 | null = null;
  /** Automatic quality: step down after sustained low frame rate, unless the player chose one. */
  private autoQuality = true;
  private slowTime = 0;
  readonly audio = new AudioEngine();
  private shakeEnabled = true;
  private rumbleEnabled = true;
  private autosaveTimer = 0;
  /** The docking checklist stays hidden right after leaving the bay. */
  private undockedAt = -100;
  private frameErrorReported = false;
  /** Sectors the player has left, as they were when left. */
  private memory: Record<string, SectorSnapshot> = {};
  /** Points of interest found anywhere. */
  private discovered = new Set<string>();
  private jumpedAt = -100;
  private deathCause: DeathCause | null = null;
  /** The cruise autopilot's destination while it flies; progress guards against circling. */
  private cruise: { order: CruiseOrder; label: string; best: number; bestAt: number } | null = null;
  /** Wall-clock times until which the kill beat freezes, then slows, the game. */
  private freezeUntil = 0;
  private slowUntil = 0;
  /** Index into TUTORIAL, or null when no tutorial is running. */
  private tutorialStep: number | null = null;
  private tutorialStarted = 0;
  private tutorialStart = { heading: 0, credits: 0 };
  /** Later tutorial steps whose verb the player has already done. */
  private readonly tutorialLearned = new Set<string>();
  /** Launch new games with flight assist on (a setting). */
  private startAssisted = true;
  /** Simulation tick the launch from the bay ends; the controls are held until then. */
  private launchUntilTick = -1;
  /** The fight lesson's pirate has been sent. */
  private sparringSent = false;
  /** Read by the tutorial and the tips: the brake held, and the last touch on a flight control. */
  private braking = false;
  private lastFlightInput = 0;
  private manualSince: number | null = null;
  private lastHitAt = -100;
  private tipsEnabled = true;
  private readonly tips = new TipCoach(TUTORIAL_RULES.tips, loadTipHistory());
  private tip: string | null = null;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly store: HudStore) {
    this.renderer = this.createRenderer();
    // ?quality=low|medium|high pins the graphics level (handy on weak machines and in tests).
    const requested = new URLSearchParams(window.location.search).get('quality') as Quality | null;
    if (requested && QUALITIES.includes(requested)) {
      this.autoQuality = false;
      this.renderer.setQuality(requested);
    }
    this.input = new InputController(canvas, {
      gameplayAllowed: () => !this.gameplayPaused(),
      toggleFlightMode: () => {
        const ship = this.sim.world.ships.get(this.sim.playerId);
        if (ship) this.sim.setFlightMode(this.sim.playerId, ship.mode === 'newtonian' ? 'assisted' : 'newtonian');
        this.publish();
      },
      toggleSteering: () => this.publish(),
      toggleHelp: () => this.store.update({ help: !this.store.getSnapshot().help }),
      toggleDebug: () => this.store.update({ debug: !this.store.getSnapshot().debug }),
      togglePause: () => {
        const { menu } = this.store.getSnapshot();
        if (menu === 'main') return;
        this.store.update({ menu: menu === 'pause' ? null : 'pause', paused: false });
      },
      jettison: () => {
        // Two presses within a second, so a stray key does not dump a full hold.
        const now = this.clock;
        if (now - this.jettisonArmedAt < 1) {
          this.sim.jettison(this.sim.playerId);
          this.jettisonArmedAt = -10;
        } else this.jettisonArmedAt = now;
        this.publish();
      },
      cycleQuality: () => {
        const next = QUALITIES[(QUALITIES.indexOf(this.renderer.currentQuality) + 1) % QUALITIES.length];
        this.autoQuality = false;
        this.renderer.setQuality(next);
        this.publish();
      },
      cycleTarget: () => {
        const me = this.sim.world.ships.get(this.sim.playerId);
        if (!me) return;
        const hostiles = hostilesNear(this.sim.world, this.sim.playerId, me.definition.sensors.range);
        if (hostiles.length === 0) this.target = null;
        else this.target = hostiles[(hostiles.indexOf(this.target ?? -1) + 1) % hostiles.length];
        this.publish();
      },
      toggleMap: () => this.store.update({ mapOpen: !this.store.getSnapshot().mapOpen, fleetOpen: false }),
      cycleAimedSystem: () => {
        const order = [null, 'engines', 'reactor', 'shieldGenerator', 'sensors'] as const;
        this.aimedSystem = order[(order.indexOf(this.aimedSystem) + 1) % order.length];
        this.publish();
      },
      toggleDetails: () => this.store.update({ hudDetails: !this.store.getSnapshot().hudDetails }),
      toggleFleet: () => {
        this.store.update({ fleetOpen: !this.store.getSnapshot().fleetOpen, mapOpen: false });
        // Opening the panel pauses the frame loop, so record this lesson at its source.
        this.updateTutorial([]);
        this.publish();
      },
      dockOrUndock: () => {
        const ship = this.sim.world.ships.get(this.sim.playerId);
        if (!ship || ship.destroyed) return;
        const gate = gateStatus(this.sim.world, this.sim.playerId);
        if (ship.docked === null && boardingStatus(this.sim)?.ready) {
          const loot = boardDisabled(this.sim);
          if (loot.ok) this.notices.push({ text: 'boarded', kind: 'completed', reward: loot.credits, at: this.clock, id: -9500 - this.sim.world.tick });
        } else if (ship.docked !== null) this.undock();
        else if (gate?.ready) this.jumpThrough(gate.id);
        else {
          const result = this.sim.requestDock(this.sim.playerId);
          this.dockRefused = result.ok ? null : { refusals: result.refusals, at: this.clock };
        }
        this.publish();
      },
      scanOrRelaunch: () => {
        if (this.sim.world.ships.get(this.sim.playerId)?.destroyed) this.restart();
        else this.sim.scan(this.sim.playerId);
      },
      zoom: (factor) => {
        if (this.photo) this.photo.zoom = Math.min(6, Math.max(0.15, this.photo.zoom * factor));
        else this.renderer.rig.zoomBy(factor);
      },
      togglePhoto: () => this.togglePhoto(),
      photoKey: (key) => {
        if (!this.photo) return;
        if (key === 'shot') this.shotPending = true;
        else this.store.update({ photo: { hint: !this.store.getSnapshot().photo?.hint } });
      },
      useAbility: (kind) => this.useAbility(kind),
      padVerb: (direction) => {
        const fitted = new Set(abilityStatus(this.sim.world, this.sim.playerId, this.sim.dt).map((a) => a.kind));
        const verb = padVerb(direction, fitted, readTelemetry(this.sim.world, this.sim.playerId)?.missilesInbound ?? 0);
        if (verb) this.useAbility(verb);
        else this.renderer.rig.zoomBy(direction === 'up' ? 1 / 1.15 : 1.15);
      },
      uiBack: () => {
        const { menu, mapOpen, fleetOpen, help } = this.store.getSnapshot();
        if (mapOpen || fleetOpen) this.store.update({ mapOpen: false, fleetOpen: false });
        else if (help) this.store.update({ help: false });
        else if (menu === 'pause') this.store.update({ menu: null, paused: false });
      },
      deviceChanged: (device) => {
        document.body.classList.toggle('gamepad', device === 'gamepad');
        document.body.classList.toggle('touch', device === 'touch');
        this.store.update({ device });
      },
      toggleCruise: () => {
        if (this.cruise) this.endCruise('off');
        else this.startCruise();
        this.publish();
      },
    });
    window.addEventListener('gamepadconnected', this.onPadConnected);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  /** A module verb on its key; a refusal says why (cooldown, no fuel), once. */
  private useAbility(kind: AbilityKind): void {
    const ship = this.sim.world.ships.get(this.sim.playerId);
    if (!ship || ship.destroyed || this.gameplayPaused()) return;
    if (this.sim.useAbility(this.sim.playerId, kind)) return;
    const block = abilityBlock(this.sim.world, this.sim.playerId, kind);
    if (block && block !== 'docked') this.audio.deny();
  }

  attachRadar(canvas: HTMLCanvasElement | null): void {
    this.radar = canvas;
  }

  // Station actions, called from the docked station panel.
  undock(): void {
    this.sim.undock(this.sim.playerId);
    this.undockedAt = this.clock;
    this.publish();
  }

  trade(resource: string, units: number, side: 'buy' | 'sell'): void {
    this.sim.trade(this.sim.playerId, resource, units, side);
    this.publish();
  }

  service(kind: 'repair' | 'refuel'): void {
    this.sim.service(this.sim.playerId, kind);
    this.publish();
  }

  acceptContract(id: number): void {
    this.sim.acceptContract(id);
    this.publish();
  }

  handInContract(id: number): void {
    this.sim.handInContract(id);
    this.publish();
  }

  abandonContract(id: number): void {
    this.sim.abandonContract(id);
    this.publish();
  }

  buyLicence(id: string): void {
    if (!this.sim.buyLicence(id).ok) this.audio.deny();
    this.publish();
  }

  invest(): void {
    if (!this.sim.invest().ok) this.audio.deny();
    this.publish();
  }

  buyShip(id: string): void {
    this.sim.buyShip(id);
    this.publish();
  }

  sellShip(id: number): void {
    this.sim.sellShip(id);
    this.publish();
  }

  boardShip(id: number): void {
    if (this.sim.boardShip(id).ok) this.target = null;
    this.publish();
  }

  hirePilot(id: number): void {
    this.sim.hirePilot(id);
    this.publish();
  }

  assignPilot(pilotId: number, shipId: number): void {
    this.sim.assignPilot(pilotId, shipId);
    this.publish();
  }

  dismissPilot(id: number): void {
    this.sim.dismissPilot(id);
    this.publish();
  }

  setOrder(shipId: number, order: FleetOrder | null): void {
    this.sim.setOrder(shipId, order);
    this.publish();
  }

  buyWeapon(index: number, weapon: string): void {
    this.sim.buyWeapon(index, weapon);
    this.publish();
  }

  chooseCampaign(option: string): void {
    this.sim.chooseCampaign(option);
    this.publish();
  }

  sellUpgrade(id: string): void {
    this.sim.sellUpgrade(this.sim.playerId, id);
    this.publish();
  }

  buyUpgrade(id: string): void {
    this.sim.buyUpgrade(this.sim.playerId, id);
    this.publish();
  }

  attachOverlay(canvas: HTMLCanvasElement | null): void {
    this.overlay = canvas;
  }

  start(): void {
    this.lastTime = performance.now();
    const frame = (now: number) => {
      // Keep the loop alive even if one frame fails; report it once.
      try {
        this.frame(now);
      } catch (error) {
        if (!this.frameErrorReported) console.error('Frame failed', error);
        this.frameErrorReported = true;
      }
      this.frameHandle = requestAnimationFrame(frame);
    };
    this.frameHandle = requestAnimationFrame(frame);
  }

  /** Relaunch after losing the ship: a fresh sector with the insured parts of the old game. */
  restart(): void {
    // Insurance: the hold is lost, upgrades are refitted, and 10% of credits pay the premium.
    const oldShip = this.sim.world.ships.get(this.sim.playerId);
    const upgrades = oldShip ? [...oldShip.upgrades] : [];
    const credits = Math.floor(this.sim.world.credits * 0.9);
    if (this.sim.campaign) this.sim.campaign.stats.deaths++;
    const board = this.sim.missions ? carryBoard(this.sim.missions, oldShip?.kills ?? 0) : undefined;
    // The insurer always relaunches you at Outpost Alpha; the clock and every sector's memory carry on.
    stowFleet(this.sim);
    this.memory[this.sim.world.sectorId] = captureSector(this.sim);
    const tick = this.sim.world.tick;
    const sim = Simulation.fromSector(OUTPOST_ALPHA, undefined, {
      board,
      economy: this.sim.economy ?? undefined,
      fleet: this.sim.fleet,
      campaign: this.sim.campaign ?? undefined,
      playerShip: oldShip?.baseDefinition.id,
      startDocked: true,
    });
    sim.world.tick = tick;
    const home = this.memory[OUTPOST_ALPHA.id];
    if (home) applySectorSnapshot(sim, home);
    delete this.memory[OUTPOST_ALPHA.id];
    markDiscovered(sim, this.discovered);
    sim.world.credits = credits;
    installUpgrades(sim.world, sim.playerId, upgrades);
    this.replaceSim(sim);
  }

  /** A brand-new game, optionally with the guided first flight. */
  newGame(tutorial: boolean): void {
    this.memory = {};
    this.discovered = new Set();
    this.replaceSim(Simulation.fromSector(OUTPOST_ALPHA));
    if (this.startAssisted) this.sim.setFlightMode(this.sim.playerId, 'assisted');
    this.tutorialStep = tutorial ? 0 : null;
    this.tutorialLearned.clear();
    this.sparringSent = false;
    this.tips.clear(this.clock);
    this.tip = null;
    if (tutorial) this.launch();
    this.beginTutorialStep();
    this.store.update({ menu: null });
    this.publish();
  }

  /**
   * The first sortie opens in open space: the sector's pirates stay away until the
   * lessons end, and the ship leaves the bay on its own while the camera pulls out.
   */
  private launch(): void {
    this.sim.holdHostiles(true);
    this.sim.undock(this.sim.playerId);
    this.sim.drainEvents();
    this.undockedAt = this.clock;
    this.launchUntilTick = this.sim.world.tick + Math.round(TUTORIAL_RULES.launchSeconds / this.sim.dt);
    this.renderer.rig.pullOut(TUTORIAL_RULES.launchZoom, TUTORIAL_RULES.launchSeconds);
  }

  /** The lessons are over (done or skipped): the sector's pirates come back after a while. */
  private endTutorial(): void {
    this.tutorialStep = null;
    this.sim.holdHostiles(false, TUTORIAL_RULES.releaseSeconds);
  }

  /** Saves the current game into a slot. Saves only happen between steps, so the state is consistent. */
  async saveTo(slot: SlotId): Promise<void> {
    // A deliberate save after death records the insured relaunch, never a live zero-hull ship.
    if (this.sim.world.ships.get(this.sim.playerId)?.destroyed) this.restart();
    const file = encodeSave(serialize({ sim: this.sim, memory: this.memory, discovered: this.discovered }));
    await saveStore.put({ slot, savedAt: Date.now(), playtime: this.sim.world.tick / 60, credits: this.sim.world.credits, file });
  }

  /** Loads a save file (from a slot or an imported file). Throws a readable error when it is damaged. */
  load(file: unknown): void {
    const data = decodeSave(file);
    const state = restore(data);
    this.memory = state.memory;
    this.discovered = state.discovered;
    this.replaceSim(state.sim);
    // Older clients could save after death without applying insurance.
    if (this.sim.world.ships.get(this.sim.playerId)?.destroyed) this.restart();
    this.tutorialStep = null;
    this.launchUntilTick = -1;
    this.store.update({ menu: null });
  }

  exportCurrent() {
    return encodeSave(serialize({ sim: this.sim, memory: this.memory, discovered: this.discovered }));
  }

  private rumble(strength: number, ms: number): void {
    if (this.rumbleEnabled) this.input.rumble(strength, ms);
  }

  applySettings(settings: Settings): void {
    this.audio.setVolumes(settings.masterVolume, settings.effectsVolume, settings.musicVolume);
    this.input.bindings = { ...DEFAULT_BINDINGS, ...settings.bindings };
    this.shakeEnabled = settings.cameraShake;
    this.rumbleEnabled = settings.rumble;
    this.renderer.rig.shakeEnabled = settings.cameraShake;
    this.input.steering = settings.mouseSteering;
    this.startAssisted = settings.startAssisted;
    this.tipsEnabled = settings.tips;
    this.radioEnabled = settings.radio;
    if (!new URLSearchParams(window.location.search).get('quality')) {
      this.autoQuality = settings.quality === 'auto';
      if (settings.quality !== 'auto') this.renderer.setQuality(settings.quality);
    }
    this.publish();
  }

  skipTutorial(): void {
    this.endTutorial();
    this.publish();
  }

  private beginTutorialStep(): void {
    const t = readTelemetry(this.sim.world, this.sim.playerId);
    this.tutorialStarted = this.clock;
    this.tutorialStart = { heading: t?.heading ?? 0, credits: t?.credits ?? 0 };
  }

  private createRenderer(): SpaceRenderer {
    const sector = getSector(this.sim.world.sectorId);
    return new SpaceRenderer(this.canvas, this.sim, sector.environment.nebulaSeed, sector.environment.planet, sector.environment.look);
  }

  /** Through the gate: the sector left behind is remembered, the destination restored. */
  jumpThrough(gateId: string): void {
    const from = this.sim.world.sectorId;
    const { sim, left } = jump(this.sim, gateId, this.memory, this.discovered);
    this.memory[from] = left;
    delete this.memory[sim.world.sectorId];
    this.replaceSim(sim);
    this.jumpedAt = this.clock;
    this.audio.jump();
    // Sectors with their own physics say so on arrival.
    if (getSector(sim.world.sectorId).rules) this.notices.push({ text: `rule:${sim.world.sectorId}`, kind: 'abandoned', reward: 0, at: this.clock, id: -8000 - Math.round(this.clock) });
    this.publish();
    void this.saveTo('auto').catch(() => undefined);
  }

  private replaceSim(sim: Simulation): void {
    const zoom = this.renderer.rig.zoomLevel;
    const quality = this.renderer.currentQuality;
    this.renderer.dispose();
    this.sim = sim;
    this.deathCause = null;
    this.renderer = this.createRenderer();
    this.renderer.rig.zoomBy(zoom);
    this.renderer.rig.shakeEnabled = this.shakeEnabled;
    this.renderer.setQuality(quality);
    this.stepper.reset();
    this.lastTime = performance.now();
    this.launchUntilTick = -1;
    this.autosaveTimer = 0;
    this.target = null;
    this.cruise = null;
    this.gains.clear();
    this.dockRefused = null;
    this.notices = [];
    this.resize();
    this.publish();
  }

  private readonly onPadConnected = () => {
    this.notices.push({ text: 'padConnected', kind: 'abandoned', reward: 0, at: this.clock, id: -9900 - Math.round(this.clock * 10) });
  };

  dispose(): void {
    window.removeEventListener('gamepadconnected', this.onPadConnected);
    cancelAnimationFrame(this.frameHandle);
    this.resizeObserver.disconnect();
    this.input.dispose();
    this.renderer.dispose();
    this.audio.dispose();
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.canvas;
    this.renderer.resize(clientWidth, clientHeight, window.devicePixelRatio);
  }

  /** The same pause boundary for fixed steps and immediate input actions. */
  private gameplayPaused(): boolean {
    const s = this.store.getSnapshot();
    return s.paused || s.menu !== null || s.mapOpen || s.fleetOpen || s.help || this.photo !== null;
  }

  private frame(now: number): void {
    const elapsed = Math.max(0, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.clock += elapsed;
    const snapshot = this.store.getSnapshot();
    if (this.photo) this.movePhotoCamera(elapsed);

    const docked = this.sim.world.ships.get(this.sim.playerId)?.docked != null;
    this.input.pollGamepad(this.clock, snapshot.menu !== null || snapshot.mapOpen || snapshot.fleetOpen || snapshot.help || snapshot.paused || docked);
    // Polling can open a panel or leave photo mode in this same frame.
    const help = this.store.getSnapshot().help;
    const paused = this.gameplayPaused();

    // The camera from the last frame is close enough to turn the cursor into a world point.
    // The right stick points the nose the way it is pushed, as seen on screen.
    const stick = this.input.stickAim;
    const ship = stick ? this.sim.world.bodies.get(this.sim.playerId) : undefined;
    if (stick && ship) {
      const width = this.canvas.clientWidth || 1;
      const height = this.canvas.clientHeight || 1;
      const at = this.renderer.worldToScreen(ship.position, width, height);
      const reach = Math.min(width, height) * PAD_AIM_REACH;
      this.aim = this.renderer.screenToWorld(((at.x + stick.x * reach) / width) * 2 - 1, -(((at.y - stick.y * reach) / height) * 2 - 1));
    } else {
      this.aim = this.input.pointer ? this.renderer.screenToWorld(this.input.pointer.x, this.input.pointer.y) : null;
    }

    let alpha = 1;
    if (paused || help) {
      this.stepper.reset();
    } else {
      this.updateTarget();
      // One command per frame, applied to every fixed step the frame runs.
      let command = this.input.command(this.aim);
      const burning = command.thrust !== 0 || command.strafe !== 0;
      const touched = command.thrust !== 0 || command.strafe !== 0 || command.turn !== 0 || command.brake;
      // The launch holds the controls; a hand on them takes the ship at once.
      if (this.sim.world.tick < this.launchUntilTick && touched) this.launchUntilTick = -1;
      if (this.sim.world.tick < this.launchUntilTick) command = { ...command, thrust: LAUNCH_THRUST, aim: null };
      this.braking = command.brake;
      if (touched) this.lastFlightInput = this.clock;
      this.manualSince = burning && !this.cruise ? (this.manualSince ?? this.clock) : null;
      // Any hand on the flight controls takes the ship back from the autopilot.
      if (this.cruise && touched) this.endCruise('off');
      this.sim.setCommand(this.sim.playerId, { ...command, cruise: this.cruise?.order ?? null, target: this.target, targetSystem: this.target !== null ? this.aimedSystem : null });
      const result = this.stepper.advance(elapsed * this.timeScale());
      for (let i = 0; i < result.steps; i++) this.sim.step();
      alpha = result.alpha;
      this.stepsThisWindow += result.steps;
      this.droppedTotal += result.droppedTime;
      const events = this.sim.drainEvents();
      this.updateCruise();
      this.audio.handle(this.sim, events);
      this.updateTutorial(events);
      this.updateTips(events);
      this.autosave(elapsed, events);
      this.radio.handle(this.sim, events, this.clock);
      if (events.length) {
        this.renderer.handleEvents(this.sim, events);
        for (const event of events) {
          const mine = event.type === 'collision' && (event.a === this.sim.playerId || event.b === this.sim.playerId);
          if (mine && event.type === 'collision' && event.losses.some((l) => l.ship === this.sim.playerId && l.hull > 0)) {
            this.hits++;
            this.rumble(0.6, 160);
          }
          if (event.type === 'hit' && event.target === this.sim.playerId) this.rumble(0.3, 80);
          if (event.type === 'shipDestroyed' && event.by === this.sim.playerId && event.id !== this.sim.playerId) {
            this.freezeUntil = this.clock + KILL_BEAT.freeze;
            this.slowUntil = this.freezeUntil + KILL_BEAT.slow;
            this.rumble(0.8, 200);
          }
          if (event.type === 'shipDestroyed' && event.id === this.sim.playerId) {
            this.hits++;
            this.rumble(1, 450);
            this.deathCause = this.causeOfDeath(event.by, events);
          }
          if (event.type === 'hit' && event.attacker === this.sim.playerId && this.sim.world.ships.has(event.target)) this.hitFlash = 1;
          if (event.type === 'morale' && event.state !== 'rallied') {
            // Only what the player can act on: a crew giving up nearby, or the pirate they are fighting running.
            const me = this.sim.world.bodies.get(this.sim.playerId)?.position;
            const them = this.sim.world.bodies.get(event.ship)?.position;
            const near = me && them && Math.hypot(them.x - me.x, them.y - me.y) < 1500;
            if (near && (event.state === 'surrendered' || event.ship === this.target)) {
              this.notices.push({ text: `morale:${event.state}`, kind: event.state === 'surrendered' ? 'completed' : 'abandoned', reward: 0, at: this.clock, id: -9700 - event.ship });
            }
          }
          if (event.type === 'cargo' && event.state !== 'strain') {
            const states = ['shattered', 'detonated', 'bonusLost'];
            this.notices.push({ text: `cargo:${event.state}`, kind: event.state === 'bonusLost' ? 'abandoned' : 'failed', reward: 0, at: this.clock, id: -20000 - event.id * 4 - states.indexOf(event.state) });
            if (event.state !== 'bonusLost') this.rumble(event.state === 'detonated' ? 1 : 0.5, 300);
          }
          if (event.type === 'discovered') {
            this.discovered.add(event.id);
            this.notices.push({ text: `poi:${event.kind}`, kind: 'completed', reward: event.credits, at: this.clock, id: -2 - this.discovered.size });
          }
          if (event.type === 'subsystemDamaged' && event.ship === this.sim.playerId) {
            this.notices.push({ text: `system:${event.system}`, kind: event.health === 0 ? 'failed' : 'abandoned', reward: 0, at: this.clock, id: -1000 - Math.round(this.clock * 10) });
          }
          if (event.type === 'news' && (event.item.kind === 'eventStarted' || event.item.kind === 'traderLost')) {
            this.notices.push({ text: `news:${event.item.kind}:${event.item.subject}`, kind: event.item.kind === 'traderLost' ? 'failed' : 'abandoned', reward: 0, at: this.clock, id: -5000 - event.item.tick });
          }
          if (event.type === 'fleet' && ['lost', 'quit', 'unpaid', 'attacked', 'skill'].includes(event.note.kind)) {
            const n = event.note;
            const bad = n.kind === 'lost' || n.kind === 'quit' || n.kind === 'unpaid';
            this.notices.push({ text: `fleet:${n.kind}:${n.ship ?? ''}:${n.pilot ?? ''}`, kind: bad ? 'failed' : 'abandoned', reward: 0, at: this.clock, id: -9000 - n.tick });
          }
          if (event.type === 'campaign') {
            if (event.finished) {
              const c = this.sim.campaign!;
              this.store.update({ campaignEnding: { branch: c.branch, minutes: Math.round((this.sim.world.tick - c.stats.startTick) / 3600), deaths: c.stats.deaths } });
            }
            this.notices.push({ text: `campaign:${event.step}`, kind: 'completed', reward: event.credits, at: this.clock, id: -7000 - this.sim.campaign!.step });
          }
          if (event.type === 'rank') {
            this.notices.push({ text: `rank:${event.rank}`, kind: 'completed', reward: event.credits, at: this.clock, id: -30000 - event.rank });
            this.rumble(0.4, 250);
          }
          if (event.type === 'incident') this.incidentNotice(event);
          if (event.type === 'boss' && (event.stage === 'phase' || event.stage === 'defeated')) {
            this.notices.push({ text: `boss:${event.boss}:${event.stage}`, kind: event.stage === 'defeated' ? 'completed' : 'failed', reward: event.credits, at: this.clock, id: -34000 - event.ship * 8 - event.phase });
            this.rumble(event.stage === 'defeated' ? 0.9 : 0.6, 300);
          }
          if (event.type === 'eliteDown' && event.credits > 0) {
            this.notices.push({ text: 'eliteDown', kind: 'completed', reward: event.credits, at: this.clock, id: -33000 - event.ship });
          }
          if (event.type === 'dividend') {
            this.notices.push({ text: `dividend:${event.station}`, kind: 'completed', reward: event.credits, at: this.clock, id: -31000 - Math.round(this.clock) });
          }
          if (event.type === 'contract') {
            this.notices.push({ text: event.kind, kind: event.outcome, reward: event.reward, at: this.clock, id: event.id });
          }
          if (event.type === 'collected' && event.ship === this.sim.playerId) {
            const gain = this.gains.get(event.resource);
            // Merge pickups into one line while they keep coming.
            this.gains.set(event.resource, { units: (gain && this.clock - gain.at < 2.5 ? gain.units : 0) + event.units, at: this.clock });
          }
        }
      }
    }

    const frameDt = paused || help ? 0 : Math.min(elapsed * this.timeScale(), 0.1);
    // Keep a nearby target in frame so dogfights stay on screen.
    const targetBody = this.target !== null ? this.sim.world.bodies.get(this.target) : undefined;
    const targetShip = this.target !== null ? this.sim.world.ships.get(this.target) : undefined;
    const boss = (targetShip?.baseDefinition.id === 'dreadmaw' || !!targetShip?.boss) && !targetShip?.destroyed;
    const me = this.sim.world.bodies.get(this.sim.playerId);
    const gap = targetBody && me ? Math.hypot(targetBody.position.x - me.position.x, targetBody.position.y - me.position.y) : Infinity;
    const frameTarget = targetBody && gap < (boss ? 1600 : 650) ? targetBody.position : null;
    this.audio.update(this.sim, !paused && !help, elapsed);
    const cutting = this.sim.world.ships.get(this.sim.playerId)?.weapons.some((w) => w.definition.kind === 'mining' && w.beam?.hit != null && this.sim.world.asteroids.has(w.beam.hit));
    const stats = this.renderer.render(this.sim, alpha, frameDt, { aim: this.input.steering ? this.aim : null, frame: frameTarget, boss: boss && frameTarget !== null, closeUp: cutting ? MINING_RULES.cameraZoom : 1, photo: this.photo });
    if (this.shotPending) {
      this.shotPending = false;
      this.savePhoto();
    }
    if (this.radar) drawRadar(this.radar, this.sim, this.clock, this.target);
    this.hitFlash = Math.max(0, this.hitFlash - elapsed * 6);
    // Docked, the scene slides aside so the ship stays visible next to the station panel.
    const parked = this.sim.world.ships.get(this.sim.playerId)?.docked !== null && snapshot.menu === null;
    this.renderer.setSceneShift(parked && window.innerWidth >= 1100 ? 0.22 : 0);
    if (this.overlay && !this.photo) drawTargeting(this.overlay, this.sim, this.renderer, this.target, this.hitFlash, this.input.pointer, this.waypoints(), this.markers(), this.labels.stop(), this.cruiseMarker());

    this.fpsFrames++;
    this.fpsTime += elapsed;
    if (this.fpsTime >= 0.5) {
      this.fps = this.fpsFrames / this.fpsTime;
      this.fpsFrames = 0;
      this.fpsTime = 0;
      this.adaptQuality(document.visibilityState === 'visible' && !paused && !help);
    }
    this.hudTimer += elapsed;
    if (this.hudTimer >= HUD_INTERVAL) {
      const frames = Math.max(1, Math.round(this.hudTimer * Math.max(this.fps, 1)));
      this.publish({
        fps: this.fps,
        frameMs: elapsed * 1000,
        stepsPerFrame: this.stepsThisWindow / frames,
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
      });
      this.hudTimer = 0;
      this.stepsThisWindow = 0;
    }
  }

  private updateTutorial(events: ReturnType<Simulation['drainEvents']>): void {
    if (this.tutorialStep === null) return;
    // The launch is the game's flying, not the player's: no lesson counts until it ends.
    if (this.sim.world.tick < this.launchUntilTick) {
      this.beginTutorialStep();
      return;
    }
    const telemetry = readTelemetry(this.sim.world, this.sim.playerId);
    if (!telemetry) return;
    // The fight lesson sends its own pirate once the ship is out in space.
    if (TUTORIAL[this.tutorialStep].id === 'fight' && !this.sparringSent && !telemetry.docked) {
      this.sparringSent = this.sim.spawnSparring(TUTORIAL_RULES.sparring.ship, TUTORIAL_RULES.sparring.distance) !== null;
    }
    const ctx = { telemetry, events, playerId: this.sim.playerId, stepTime: this.clock - this.tutorialStarted, fleetOpen: this.store.getSnapshot().fleetOpen, braking: this.braking, start: this.tutorialStart };
    for (let i = this.tutorialStep + 1; i < TUTORIAL.length; i++) if (TUTORIAL[i].early?.(ctx)) this.tutorialLearned.add(TUTORIAL[i].id);
    // Exit velocity is not the pilot's first burn; still remember other early actions.
    if (TUTORIAL[this.tutorialStep].id === 'thrust' && this.manualSince === null) return;
    if (!TUTORIAL[this.tutorialStep].done(ctx)) return;
    this.audio.click();
    let next = this.tutorialStep + 1;
    while (next < TUTORIAL.length && this.tutorialLearned.has(TUTORIAL[next].id)) next++;
    if (next < TUTORIAL.length) this.tutorialStep = next;
    else this.endTutorial();
    if (this.tutorialStep === null) this.notices.push({ text: 'tutorial', kind: 'completed', reward: 0, at: this.clock, id: -1 });
    this.beginTutorialStep();
  }

  /** The contextual tip for this moment, from what the ship is doing. */
  private updateTips(events: ReturnType<Simulation['drainEvents']>): void {
    const me = this.sim.playerId;
    if (events.some((e) => (e.type === 'hit' && e.target === me) || (e.type === 'collision' && (e.a === me || e.b === me)))) this.lastHitAt = this.clock;
    const telemetry = readTelemetry(this.sim.world, me);
    if (!this.tipsEnabled || !telemetry || this.sim.world.tick < this.launchUntilTick) {
      this.tip = null;
      return;
    }
    const world = this.sim.world;
    const body = world.bodies.get(me);
    const obstacle = body && telemetry.speed > 1 ? nearestObstacle(world, me, Math.min(1500, telemetry.speed * TUTORIAL_RULES.tips.impactSeconds)) : null;
    let destinationAhead: number | null = null;
    if (body && telemetry.speed > 20) {
      const course = Math.atan2(body.velocity.y, body.velocity.x);
      for (const place of this.cruiseTargets()) {
        const dx = place.position.x - body.position.x;
        const dy = place.position.y - body.position.y;
        const off = Math.abs(((Math.atan2(dy, dx) - course + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        if (off < (CRUISE_PICK_DEGREES * Math.PI) / 180) destinationAhead = Math.max(destinationAhead ?? 0, Math.hypot(dx, dy));
      }
    }
    const ship = world.ships.get(me);
    const hostiles = ship ? hostilesNear(world, me, sensorRange(ship)) : [];
    const tip = this.tips.update(
      {
        now: this.clock,
        telemetry,
        braking: this.braking,
        idle: this.clock - this.lastFlightInput,
        impactIn: obstacle?.timeToImpact ?? null,
        cruising: this.cruise !== null,
        manualFor: this.manualSince === null ? 0 : this.clock - this.manualSince,
        destinationAhead,
        sinceHit: this.clock - this.lastHitAt,
        hunted: hostiles.some((id) => world.pilots.get(id)?.target === me),
        targetLocked: this.target !== null,
        fragileStrain: (() => {
          const fragile = this.sim.missions?.active.find((c) => c.cargo);
          return fragile?.cargo ? fragile.cargo.g / (this.sim.missions!.rules.modifiers.fragile.maxG) : null;
        })(),
        surrenderNear: (() => {
          const board = boardingStatus(this.sim);
          return !!board && board.surrendered && !board.ready;
        })(),
      },
      () => {
        try {
          localStorage.setItem(TIPS_KEY, JSON.stringify(this.tips.history));
        } catch {
          // Not critical: the tips only come back a few more times.
        }
      },
    );
    this.tip = tip?.text ?? null;
  }

  /** Autosave on docking and every two minutes in flight; never while destroyed. */
  private autosave(elapsed: number, events: ReturnType<Simulation['drainEvents']>): void {
    this.autosaveTimer += elapsed;
    const docked = events.some((e) => e.type === 'docked' && e.ship === this.sim.playerId);
    const ship = this.sim.world.ships.get(this.sim.playerId);
    if (!ship || ship.destroyed) return;
    if (docked || this.autosaveTimer >= 120) {
      this.autosaveTimer = 0;
      void this.saveTo('auto').catch(() => undefined);
    }
  }

  /** Game time per wall second: 0 in the kill freeze, slow just after it, otherwise 1. */
  private timeScale(): number {
    if (this.clock < this.freezeUntil) return 0;
    if (this.clock < this.slowUntil) return KILL_BEAT.scale;
    return 1;
  }

  /** Names what broke the player's ship: a shooter, or the body it hit in the fatal step. */
  private causeOfDeath(by: number | null, events: ReturnType<Simulation['drainEvents']>): DeathCause {
    const world = this.sim.world;
    const me = this.sim.playerId;
    // Rounds with no ship behind them: meteors and blasts the director set off.
    if (by === -1) return { kind: 'hazard', ship: null, speed: 0 };
    if (by !== null) return { kind: 'weapon', ship: world.ships.get(by)?.baseDefinition.id ?? null, speed: 0 };
    for (const event of events) {
      if (event.type !== 'collision' || (event.a !== me && event.b !== me) || event.damage <= 0) continue;
      const other = event.a === me ? event.b : event.a;
      const ship = world.ships.get(other);
      if (ship) return { kind: 'ram', ship: ship.baseDefinition.id, speed: event.speed };
      if (world.stations.has(other)) return { kind: 'station', ship: null, speed: event.speed };
      return { kind: 'rock', ship: null, speed: event.speed };
    }
    return { kind: 'other', ship: null, speed: 0 };
  }

  /** Drop a dead or out-of-range target; auto-acquire the nearest hostile when there is none. */
  private updateTarget(): void {
    const me = this.sim.world.ships.get(this.sim.playerId);
    if (!me) return;
    if (me.docked !== null) {
      this.target = null;
      return;
    }
    const range = me.definition.sensors.range;
    const hostiles = hostilesNear(this.sim.world, this.sim.playerId, range * 1.2);
    if (this.target !== null && !hostiles.includes(this.target)) this.target = null;
    if (this.target === null) {
      // Auto-lock only what is a threat now: a hostile inside fighting distance, or one already
      // hunting the player. A patrol far off on the edge of sensors waits for Tab.
      const world = this.sim.world;
      const close = hostilesNear(world, this.sim.playerId, Math.min(range, AUTO_LOCK_RANGE));
      const hunting = hostiles.filter((id) => world.pilots.get(id)?.target === this.sim.playerId);
      this.target = close[0] ?? hunting[0] ?? null;
    }
  }

  /**
   * Places the autopilot can fly to: a station's approach lane, the gates, and where
   * active contracts and the story lead.
   */
  private cruiseTargets(): { label: string; position: Vec2; stopRadius: number }[] {
    const world = this.sim.world;
    const list: { label: string; position: Vec2; stopRadius: number }[] = [];
    for (const [id, station] of world.stations) {
      const approach = bayEntryPoint(world, id, CRUISE_STOP.bayEntry);
      if (approach) list.push({ label: this.labels.station(station.name), position: approach, stopRadius: CRUISE_STOP.station });
    }
    for (const gate of world.gates.values()) list.push({ label: `⟶ ${this.labels.sector(gate.to)}`, position: gate.position, stopRadius: CRUISE_STOP.gate });
    for (const w of this.waypoints()) {
      // A waypoint on a gate is the route out: the gate entry already covers it.
      if ([...world.gates.values()].some((g) => Math.hypot(g.position.x - w.position.x, g.position.y - w.position.y) < 1)) continue;
      list.push({ label: w.label, position: w.position, stopRadius: CRUISE_STOP.waypoint });
    }
    return list;
  }

  /** The destination nearest the cursor's bearing from the ship (or the nose's), if any is close. */
  private pickCruiseTarget(): { label: string; position: Vec2; stopRadius: number } | null {
    const ship = this.sim.world.ships.get(this.sim.playerId);
    const body = this.sim.world.bodies.get(this.sim.playerId);
    if (!ship || !body || ship.destroyed || ship.docked !== null) return null;
    const pointing = this.aim ? Math.atan2(this.aim.y - body.position.y, this.aim.x - body.position.x) : body.angle;
    let best: { label: string; position: Vec2; stopRadius: number } | null = null;
    let bestOff = (CRUISE_PICK_DEGREES * Math.PI) / 180;
    for (const target of this.cruiseTargets()) {
      const dx = target.position.x - body.position.x;
      const dy = target.position.y - body.position.y;
      if (Math.hypot(dx, dy) < target.stopRadius + 40) continue;
      const turn = Math.atan2(dy, dx) - pointing;
      const off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      if (off < bestOff) {
        bestOff = off;
        best = target;
      }
    }
    return best;
  }

  private startCruise(): void {
    const body = this.sim.world.bodies.get(this.sim.playerId);
    const best = this.pickCruiseTarget();
    if (!best || !body) {
      this.pushCruiseNotice('none', '');
      return;
    }
    const distance = Math.hypot(best.position.x - body.position.x, best.position.y - body.position.y);
    this.cruise = { order: { to: { ...best.position }, stopRadius: best.stopRadius }, label: best.label, best: distance, bestAt: this.clock };
    this.pushCruiseNotice('on', best.label);
  }

  /** The overlay's cruise mark: the destination while flying, else what the key would pick. */
  private cruiseMarker(): { position: Vec2; label: string; active: boolean; key: string } | null {
    const key = this.input.device === 'gamepad' ? 'Ⓨ' : this.input.device === 'touch' ? this.labels.cruise() : this.input.bindings.cruise.replace(/^Key/, '');
    if (this.cruise) return { position: this.cruise.order.to, label: this.cruise.label, active: true, key };
    // Not in a fight or with the cursor off the canvas, so the tag does not clutter combat.
    if (this.target !== null || (this.input.pointer === null && this.input.stickAim === null)) return null;
    const pick = this.pickCruiseTarget();
    return pick ? { position: pick.position, label: pick.label, active: false, key } : null;
  }

  private endCruise(reason: 'off' | 'arrived' | 'blocked' | 'contact' | null): void {
    if (!this.cruise) return;
    if (reason) this.pushCruiseNotice(reason, this.cruise.label);
    this.cruise = null;
  }

  private pushCruiseNotice(reason: string, label: string): void {
    const bad = reason === 'blocked' || reason === 'contact' || reason === 'none';
    this.notices.push({ text: `cruise:${reason}:${label}`, kind: bad ? 'failed' : 'abandoned', reward: 0, at: this.clock, id: -9800 - Math.round(this.clock * 10) });
  }

  /** Ends the cruise on arrival, at a dead end, when it stops gaining ground or a pirate closes in. */
  private updateCruise(): void {
    if (!this.cruise) return;
    const world = this.sim.world;
    const ship = world.ships.get(this.sim.playerId);
    const body = world.bodies.get(this.sim.playerId);
    if (!ship || !body || ship.destroyed || ship.docked !== null) return this.endCruise(null);
    if (ship.cruise === 'arrived') return this.endCruise('arrived');
    if (ship.cruise === 'blocked') return this.endCruise('blocked');
    const distance = Math.hypot(this.cruise.order.to.x - body.position.x, this.cruise.order.to.y - body.position.y);
    if (distance < this.cruise.best - CRUISE_PROGRESS.metres) {
      this.cruise.best = distance;
      this.cruise.bestAt = this.clock;
    } else if (this.clock - this.cruise.bestAt > CRUISE_PROGRESS.seconds) return this.endCruise('blocked');
    for (const [id, pilot] of world.pilots) {
      if (pilot.target !== this.sim.playerId) continue;
      const other = world.bodies.get(id);
      if (other && Math.hypot(other.position.x - body.position.x, other.position.y - body.position.y) < CRUISE_CONTACT_RANGE) return this.endCruise('contact');
    }
  }

  private cruiseView() {
    const body = this.sim.world.bodies.get(this.sim.playerId);
    const ship = this.sim.world.ships.get(this.sim.playerId);
    if (!this.cruise || !body) return null;
    const { to } = this.cruise.order;
    const distance = Math.max(0, Math.hypot(to.x - body.position.x, to.y - body.position.y) - this.cruise.order.stopRadius);
    return { label: this.cruise.label, distance, phase: ship?.cruise ?? 'burn' };
  }

  /**
   * The checklist is for an approach, not for loitering near the station: it shows inside
   * the last stretch, in the lit corridor with the nose on the bay, or while closing on it.
   */
  private approachingBay(status: NonNullable<ReturnType<typeof dockingStatus>>): boolean {
    if (status.distance <= APPROACH.near) return true;
    const body = this.sim.world.bodies.get(this.sim.playerId);
    const station = this.sim.world.bodies.get(status.station);
    if (!body || !station) return false;
    const { mouth, centre, axis } = status.bay;
    const dx = body.position.x - mouth.x;
    const dy = body.position.y - mouth.y;
    const along = dx * axis.x + dy * axis.y;
    const across = Math.abs(dx * axis.y - dy * axis.x);
    const inCorridor = along > 0 && along < APPROACH.corridorLength && across < APPROACH.corridorWidth;
    const toBay = { x: centre.x - body.position.x, y: centre.y - body.position.y };
    const closing = ((body.velocity.x - station.velocity.x) * toBay.x + (body.velocity.y - station.velocity.y) * toBay.y) / Math.max(1, status.distance);
    const facingBay = status.angleError < APPROACH.facingAngle;
    return (inCorridor && facingBay && closing > -APPROACH.closingSpeed) || (closing > APPROACH.closingSpeed && status.distance < APPROACH.closingRange);
  }

  private dockingView() {
    const ship = this.sim.world.ships.get(this.sim.playerId);
    if (!ship || ship.docked !== null || ship.destroyed || this.clock - this.undockedAt < 10) return null;
    const status = dockingStatus(this.sim.world, this.sim.playerId, 400);
    if (!status || status.refusals.includes('hostileStation') || !this.approachingBay(status)) return null;
    return status ? { distance: status.distance, speed: status.speed, angleError: status.angleError, refusals: status.refusals, limits: status.limits } : null;
  }

  /**
   * Where active deliveries lead: the drop or station when it is in this sector,
   * otherwise the first gate on the route there.
   */
  private waypoints(): { label: string; position: { x: number; y: number } }[] {
    const board = this.sim.missions;
    if (!board) return [];
    const here = this.sim.world.sectorId;
    const points: { label: string; position: { x: number; y: number } }[] = [];
    const story = campaignTarget(this.sim);
    if (story) {
      const label = this.labels.campaign();
      if (story.sector === here) {
        if (story.position) points.push({ label, position: story.position });
      } else {
        const gateId = nextGate(here, story.sector);
        const gate = gateId ? this.sim.world.gates.get(gateId) : undefined;
        if (gate) points.push({ label: `${label} → ${this.labels.sector(gate.to)}`, position: gate.position });
      }
    }
    for (const c of board.active) {
      if (c.escort) {
        const t = this.sim.economy?.traders.find((tr) => tr.route === c.escort!.route);
        const b = t?.shipId != null ? this.sim.world.bodies.get(t.shipId) : undefined;
        if (b) points.push({ label: this.labels.route(c.escort.route), position: b.position });
        continue;
      }
      const stop = c.recon?.drop ?? c.patrol?.stops[c.patrol.next];
      if (stop) {
        const place = board.drops.find((p) => p.id === stop)!;
        const label = this.labels.drop(stop);
        if (place.sector === here) points.push({ label, position: place.position });
        else {
          const gateId = nextGate(here, place.sector);
          const gate = gateId ? this.sim.world.gates.get(gateId) : undefined;
          if (gate) points.push({ label: `${label} → ${this.labels.sector(gate.to)}`, position: gate.position });
        }
        continue;
      }
      const d = c.delivery;
      if (!d) continue;
      const label = d.drop ? this.labels.drop(d.drop) : this.labels.station(d.station!);
      if (d.sector === here) {
        const position = d.drop ? board.drops.find((p) => p.id === d.drop)!.position : board.stations.find((s) => s.key === d.station)!.position;
        points.push({ label, position });
      } else {
        const gateId = nextGate(here, d.sector);
        const gate = gateId ? this.sim.world.gates.get(gateId) : undefined;
        if (gate) points.push({ label: `${label} → ${this.labels.sector(gate.to)}`, position: gate.position });
      }
    }
    return points;
  }

  /** On-screen labels for gates and points of interest. */
  private markers(): { label: string; position: { x: number; y: number }; colour: string }[] {
    const list: { label: string; position: { x: number; y: number }; colour: string }[] = [];
    for (const gate of this.sim.world.gates.values()) list.push({ label: `⟶ ${this.labels.sector(gate.to)}`, position: gate.position, colour: '#6fd3ff' });
    for (const t of this.sim.economy?.traders ?? []) {
      const b = t.shipId !== null ? this.sim.world.bodies.get(t.shipId) : undefined;
      if (b) list.push({ label: this.labels.route(t.route), position: b.position, colour: '#7dffb2' });
    }
    for (const [id, owned] of fleetEntities(this.sim)) {
      const b = this.sim.world.bodies.get(id);
      if (b) list.push({ label: owned.pilot?.name ?? '', position: b.position, colour: '#ffd166' });
    }
    // A boss lair is always on the map: it is somewhere to go.
    for (const state of this.sim.world.bosses) {
      const p = this.sim.world.bodies.get(state.ship)?.position;
      if (p) list.push({ label: `☠ ${this.labels.boss(state.id)}`, position: p, colour: '#ffb347' });
    }
    // Elites stand out on the scope once the sensors can see them.
    const me = this.sim.world.ships.get(this.sim.playerId);
    const at = this.sim.world.bodies.get(this.sim.playerId)?.position;
    if (me && at) {
      const reach = sensorRange(me);
      for (const [id, ship] of this.sim.world.ships) {
        if (!ship.elite || ship.destroyed) continue;
        const p = this.sim.world.bodies.get(id)?.position;
        if (p && Math.hypot(p.x - at.x, p.y - at.y) <= reach) list.push({ label: '◆', position: p, colour: '#ff5fd2' });
      }
    }
    const incident = this.sim.world.director.incident;
    if (incident && (incident.kind === 'distress' || incident.kind === 'unstableWreck')) {
      list.push({ label: incident.kind === 'distress' ? 'SOS' : '☢', position: incident.position, colour: incident.kind === 'distress' ? '#ffd166' : '#ff6b5a' });
    }
    for (const poi of this.sim.world.pointsOfInterest.values()) {
      if (poi.kind === 'deposit' && !poi.found) continue;
      list.push({ label: poi.found ? '✓' : '?', position: poi.position, colour: '#c77dff' });
    }
    return list;
  }

  private incidentNotice(event: Extract<SimEvent, { type: 'incident' }>): void {
    // The HUD panel announces and follows the incident; the feed carries how it ended.
    const shown: Record<string, 'completed' | 'failed' | 'abandoned'> = { resolved: 'completed', ambush: 'failed', expired: 'abandoned', detonated: 'failed' };
    const outcome = shown[event.stage];
    if (!outcome) return;
    this.notices.push({ text: `incident:${event.kind}:${event.stage}`, kind: outcome, reward: event.credits, at: this.clock, id: -32000 - event.id * 8 - Object.keys(shown).indexOf(event.stage) });
    if (event.stage === 'ambush' || event.stage === 'detonated') this.rumble(0.7, 260);
  }

  /**
   * Photo mode: the game pauses, the HUD goes, and a free camera starts where the follow
   * camera was. WASD pan, Q and E turn, R and F tilt, the wheel zooms, Enter saves a PNG.
   */
  togglePhoto(): void {
    const snapshot = this.store.getSnapshot();
    if (this.photo) {
      this.photo = null;
      this.input.photo = false;
      this.store.update({ photo: null });
      return;
    }
    if (snapshot.menu === 'main' || !this.sim.world.ships.has(this.sim.playerId)) return;
    this.photo = { x: 0, z: 0, yaw: 0, tilt: 55, zoom: this.renderer.rig.zoomLevel };
    this.input.photo = true;
    this.store.update({ photo: { hint: true }, menu: null, mapOpen: false, fleetOpen: false });
  }

  private movePhotoCamera(elapsed: number): void {
    const photo = this.photo!;
    const held = (code: string) => this.input.isHeld(code);
    const pan = 260 * photo.zoom * elapsed;
    const forward = (held('KeyW') ? 1 : 0) - (held('KeyS') ? 1 : 0);
    const right = (held('KeyD') ? 1 : 0) - (held('KeyA') ? 1 : 0);
    // Screen up is away from the camera, turned with the yaw.
    photo.x += (-Math.sin(photo.yaw) * forward + Math.cos(photo.yaw) * right) * pan;
    photo.z += (-Math.cos(photo.yaw) * forward - Math.sin(photo.yaw) * right) * pan;
    photo.yaw += ((held('KeyE') ? 1 : 0) - (held('KeyQ') ? 1 : 0)) * 1.2 * elapsed;
    photo.tilt = Math.min(89, Math.max(8, photo.tilt + ((held('KeyR') ? 1 : 0) - (held('KeyF') ? 1 : 0)) * 40 * elapsed));
  }

  /** The frame just drawn, as a PNG download; read in the same task as the draw. */
  private savePhoto(): void {
    this.canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      link.href = url;
      link.download = `void-frontier-${stamp}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  /** The boss bar: shown once a boss is close or hunting the player. */
  private bossView(): HudState['boss'] {
    const world = this.sim.world;
    const me = world.bodies.get(this.sim.playerId)?.position;
    if (!me) return null;
    for (const state of world.bosses) {
      const ship = world.ships.get(state.ship);
      const p = world.bodies.get(state.ship)?.position;
      if (!ship || !p || ship.destroyed) continue;
      const distance = Math.hypot(p.x - me.x, p.y - me.y);
      if (distance > 2500 && world.pilots.get(state.ship)?.target !== this.sim.playerId) continue;
      const definition = getBoss(state.id);
      return {
        id: state.id,
        trigger: definition.trigger.kind,
        hull: ship.hull / ship.definition.hull.integrity,
        shield: ship.definition.shield.capacity > 0 ? ship.shield / ship.definition.shield.capacity : 0,
        phase: state.phase,
        phases: definition.phases.map((p) => p.below),
        open: ship.boss?.open ?? false,
        distance,
      };
    }
    return null;
  }

  /** The incident the HUD panel shows, if any. */
  private incidentView(): HudState['incident'] {
    const world = this.sim.world;
    const incident = world.director.incident;
    if (!incident) return null;
    const me = world.bodies.get(this.sim.playerId)?.position;
    const placed = incident.kind === 'distress' || incident.kind === 'unstableWreck';
    return {
      kind: incident.kind,
      stage: incident.stage,
      seconds: Math.max(0, (incident.endTick - world.tick) * this.sim.dt),
      distance: placed && me ? Math.hypot(incident.position.x - me.x, incident.position.y - me.y) : null,
      covered: incident.kind === 'solarFlare' && me ? inShadow(world, me, incident.direction) : null,
    };
  }

  /** Set by the UI so canvas labels follow the chosen language. */
  labels = { boss: (id: string) => id, drop: (id: string) => id, station: (id: string) => id, sector: (id: string) => id, route: (id: string) => id, campaign: () => '', stop: () => 'Stop', cruise: () => 'Cruise' };

  /** The input controller, so on-screen controls feed the same command as the keys. */
  get flightInput(): InputController {
    return this.input;
  }

  private contractsView() {
    const board = this.sim.missions;
    if (!board) return null;
    const world = this.sim.world;
    const id = this.sim.playerId;
    const docked = world.ships.get(id)?.docked !== null;
    const stationKey = dockedStationKey(world, id);
    const scouted = (c: (typeof board.active)[number]) => {
      const stop = c.recon?.drop ?? c.patrol?.stops[c.patrol.next];
      return stop ? (board.drops.find((d) => d.id === stop)?.sector ?? null) : null;
    };
    const describe = (c: (typeof board.active)[number]) => ({
      id: c.id,
      kind: c.kind,
      elite: c.elite,
      client: c.client ?? null,
      loyalty: c.client ? (board.clients[c.client] ?? 0) : 0,
      regular: !!c.client && (board.clients[c.client] ?? 0) >= board.rules.loyalty.regularAt,
      modifier: c.modifier ?? null,
      integrity: c.cargo?.integrity ?? null,
      g: c.cargo ? c.cargo.g : null,
      maxG: c.modifier === 'fragile' ? board.rules.modifiers.fragile.maxG : null,
      bonusLost: !!c.bonusLost,
      reward: payout(board, c),
      seconds: c.duration,
      units: c.delivery?.units ?? c.mining?.units ?? c.bounty?.count ?? c.patrol?.stops.length ?? 0,
      resource: c.mining?.resource ?? null,
      drop: c.delivery?.drop ?? c.recon?.drop ?? (c.patrol ? (c.patrol.stops[c.patrol.next] ?? null) : null),
      station: c.delivery?.station ?? null,
      sector: c.delivery?.sector ?? (c.escort ? STATION_PLACEMENTS.get(c.escort.to)!.sector : scouted(c)),
      route: c.escort?.route ?? null,
      ...(c.escort ? { station: c.escort.to } : {}),
    });
    return {
      reputation: Object.fromEntries(Object.entries(board.reputation).filter(([id]) => !getFaction(id).hostile)),
      maxActive: board.rules.maxActive,
      offers: (stationKey ? (board.offers[stationKey] ?? []) : []).map(describe),
      active: board.active.map((c) => {
        const progress = contractProgress(world, board, id, c);
        return {
          ...describe(c),
          timeLeft: Math.max(0, (c.deadlineTick - world.tick) / 60),
          current: progress.current,
          target: progress.target,
          canHandIn: docked && !c.delivery && !c.patrol && !c.recon && progress.current >= progress.target,
          dropPosition: null,
        };
      }),
      history: board.history.slice(0, 6),
    };
  }

  private campaignView() {
    const campaign = this.sim.campaign;
    const step = campaign && campaignStep(campaign);
    if (!campaign || !step) return null;
    const objective = step.objective;
    const ship = this.sim.world.ships.get(this.sim.playerId);
    let progress = null;
    if (objective.kind === 'kill') progress = { current: campaign.progress, target: objective.count };
    if (objective.kind === 'deliver') progress = { current: Math.min(objective.units, ship?.cargo.get(objective.resource) ?? 0), target: objective.units };
    const options = objective.kind === 'choice' ? objective.options.map((o) => ({ id: o.id, credits: o.credits })) : null;
    // A route through the story skips the other branch's steps.
    const route = CAMPAIGN.steps.filter((s) => !s.when || !campaign.branch || s.when === campaign.branch);
    const shared = CAMPAIGN.steps.filter((s) => !s.when).length;
    const total = campaign.branch ? route.length : shared + CAMPAIGN.steps.filter((s) => s.when === CAMPAIGN.steps.find((x) => x.when)?.when).length;
    return { step: step.id, index: route.indexOf(step), total, progress, options, speaker: step.speaker };
  }

  private fleetView() {
    const sim = this.sim;
    const fleet = sim.fleet;
    const here = dockedStationKey(sim.world, sim.playerId);
    const sectorOf = (key: string) => STATION_PLACEMENTS.get(key)?.sector ?? sim.world.sectorId;
    return {
      ships: fleet.ships.map((owned) => {
        const run = owned.run;
        const status = run === null ? ('parked' as const) : run.phase;
        const leg = run && run.legs.length > 0 ? run.legs[Math.min(run.leg, run.legs.length - 1)] : null;
        const sector = status === 'escort' ? sim.world.sectorId : leg && status !== 'docked' ? leg.sector : sectorOf(owned.station);
        return {
          id: owned.id,
          ship: owned.state.ship,
          pilot: owned.pilot,
          order: owned.order,
          status,
          station: owned.station,
          heading: run?.phase === 'travel' ? run.target : null,
          sector,
          here: here !== null && isParkedAt(owned, here),
          cargo: owned.state.cargo.reduce((sum, [, units]) => sum + units, 0),
          earned: owned.earned,
          fit: {
            trade: orderProblem(owned, { kind: 'trade', from: 'ferrum_refinery', to: 'outpost_alpha_station', resource: 'machine_parts' }) === null,
            mine: orderProblem(owned, { kind: 'mine', site: CREW_RULES.sites[0].id }) === null,
            wingman: orderProblem(owned, { kind: 'wingman' }) === null,
          },
        };
      }),
      crew: fleet.crew.map((c) => ({ pilot: c.pilot, station: c.station, here: c.station === here })),
      offers: here ? (fleet.offers[here] ?? []).map((p) => ({ ...p, fee: hireFee(p) })) : [],
      pilots: payroll(fleet).length,
      maxPilots: CREW_RULES.maxPilots,
      payroll: payroll(fleet).reduce((sum, p) => sum + p.wage, 0),
      payIn: Math.max(0, (fleet.payTick - sim.world.tick) / 60),
      log: fleet.log.slice(0, 10),
    };
  }

  private careerView(key: string) {
    const career = this.sim.world.career;
    const ranks = CAREER_RULES.ranks;
    const levels = CAREER_RULES.investment.levels;
    const level = career.stakes[key] ?? 0;
    const pick = (l: (typeof levels)[number] | undefined) => (l ? { serviceDiscount: l.serviceDiscount, offerSlots: l.offerSlots, eliteOffers: l.eliteOffers, dividendPerHour: l.dividendPerHour } : null);
    return {
      rank: career.rank,
      merit: career.merit,
      rankMerit: ranks[career.rank].merit,
      nextMerit: ranks[career.rank + 1]?.merit ?? null,
      activeBonus: ranks[career.rank].activeBonus,
      offerBonus: ranks[career.rank].offerBonus,
      licences: CAREER_RULES.licences.map((l) => ({ id: l.id, price: l.price, rank: l.rank, kinds: [...l.kinds], rewardBonus: l.rewardBonus, killBounty: l.killBounty, owned: career.licences.includes(l.id) })),
      stake: {
        level,
        max: levels.length,
        current: pick(levels[level - 1]),
        next: levels[level] ? { cost: levels[level].cost, rank: levels[level].rank, ...pick(levels[level])! } : null,
      },
    };
  }

  private stationView() {
    const world = this.sim.world;
    const ship = world.ships.get(this.sim.playerId);
    if (!ship || ship.docked === null) return null;
    const station = world.stations.get(ship.docked)!;
    return {
      career: this.careerView(station.name),
      name: station.name,
      credits: world.credits,
      market: station.market.map((item) => ({
        resource: item.resource,
        stock: Math.floor(item.stock),
        held: ship.cargo.get(item.resource) ?? 0,
        buy: item.sells ? unitPrice(item, 'buy') : null,
        sell: item.buys ? unitPrice(item, 'sell') : null,
      })),
      repairCost: serviceCost(world, this.sim.playerId, 'repair'),
      refuelCost: serviceCost(world, this.sim.playerId, 'refuel'),
      faction: station.definition.faction,
      standing: world.standing[station.definition.faction] ?? 0,
      upgrades: [...new Set([...station.definition.upgrades, ...ship.upgrades])]
        .map((id) => {
          const u = getUpgrade(id);
          const locked = u.requires && (world.standing[u.requires.faction] ?? 0) < u.requires.reputation ? u.requires : null;
          const fit = upgradeFit(ship, id);
          const installed = ship.upgrades.includes(id);
          return { id, slot: u.slot, cost: u.cost, price: fit.price, tier: u.tier ?? null, replaces: fit.replaces, needs: fit.needs, superseded: fit.fitted && !installed, installed, offered: station.definition.upgrades.includes(id), locked };
        })
        // A tier below the one fitted is not for sale to this ship.
        .filter((u) => !u.superseded),
      slots: slotUsage(ship),
      shipyard: shipyardOffers(world, this.sim.playerId),
      hangar: this.sim.fleet.ships.map((owned) => ({
        id: owned.id,
        ship: owned.state.ship,
        station: owned.station,
        here: owned.station === station.name,
        value: shipValue(owned.state),
        upgrades: owned.state.upgrades.length,
        cargo: owned.state.cargo.reduce((sum, [, units]) => sum + units, 0),
      })),
      flying: ship.baseDefinition.id,
      mounts: ship.weapons.map((mount, index) => ({
        index,
        weapon: mount.definition.id,
        group: mount.hardpoint.group,
        offers: station.definition.weapons
          .map(getWeapon)
          .filter((w) => w.id !== mount.definition.id && weaponGroup(w) === mount.hardpoint.group)
          .map((w) => ({ weapon: w.id, cost: w.price - Math.round(mount.definition.price * WEAPON_RESALE) })),
      })),
    };
  }

  private adaptQuality(measuring: boolean): void {
    if (!this.autoQuality || !measuring) return;
    this.slowTime = this.fps < 45 ? this.slowTime + 0.5 : 0;
    const index = QUALITIES.indexOf(this.renderer.currentQuality);
    if (this.slowTime >= 3 && index < QUALITIES.length - 1) {
      this.renderer.setQuality(QUALITIES[index + 1]);
      this.slowTime = 0;
    }
  }

  publish(frameStats?: { fps: number; frameMs: number; stepsPerFrame: number; drawCalls: number; triangles: number }): void {
    const telemetry = readTelemetry(this.sim.world, this.sim.playerId);
    const previous = this.store.getSnapshot().stats;
    this.store.update({
      telemetry,
      proximity: nearestObstacle(this.sim.world, this.sim.playerId),
      target: readTarget(this.sim.world, this.sim.playerId, this.target),
      gains: [...this.gains.entries()].filter(([, g]) => this.clock - g.at < 2.5).map(([resource, g]) => ({ resource, units: g.units })),
      jettisonArmed: this.clock - this.jettisonArmedAt < 1,
      docking: this.dockingView(),
      sectorId: this.sim.world.sectorId,
      gate: (() => {
        const g = gateStatus(this.sim.world, this.sim.playerId, 400);
        return g ? { to: g.to, distance: g.distance, speed: g.speed, ready: g.ready } : null;
      })(),
      gravity: (() => {
        const me = this.sim.world.bodies.get(this.sim.playerId);
        return me ? gravityAt(this.sim.world, me.position) : 0;
      })(),
      jumpedAt: this.jumpedAt,
      cruise: this.cruiseView(),
      deathCause: this.deathCause,
      incident: this.incidentView(),
      radio: this.radioEnabled ? this.radio.line(this.clock) : null,
      boss: this.bossView(),
      discovered: [...this.discovered],
      news: (this.sim.economy?.news ?? []).slice(0, 8),
      events: (this.sim.economy?.events ?? []).map((e) => ({ id: e.id, secondsLeft: Math.max(0, (e.endsTick - this.sim.world.tick) / 60) })),
      fleet: this.fleetView(),
      campaign: this.campaignView(),
      boarding: boardingStatus(this.sim),
      aimedSystem: this.aimedSystem,
      campaignSector: campaignTarget(this.sim)?.sector ?? null,
      visited: [...new Set([...Object.keys(this.memory), this.sim.world.sectorId])],
      dockRefused: this.dockRefused && this.clock - this.dockRefused.at < 3 ? this.dockRefused.refusals : null,
      station: this.stationView(),
      contracts: this.contractsView(),
      tutorial:
        this.tutorialStep === null
          ? null
          : { index: this.tutorialStep, total: TUTORIAL.length, title: TUTORIAL[this.tutorialStep].title, hint: TUTORIAL[this.tutorialStep].hint },
      tip: this.tip,
      launching: this.sim.world.tick < this.launchUntilTick,
      notices: this.notices.filter((n) => this.clock - n.at < 4.5).map((n) => ({ id: n.id, kind: n.text, outcome: n.kind, reward: n.reward })),
      holdFull: (() => {
        const t = readTelemetry(this.sim.world, this.sim.playerId);
        return !!t && t.holdMass >= t.holdMaxMass - 60;
      })(),
      hits: this.hits,
      steering: this.input.steering,
      braking: this.input.isBraking(),
      stats: {
        ...previous,
        ...frameStats,
        tick: this.sim.world.tick,
        droppedSeconds: this.droppedTotal,
        entities: this.sim.world.entityCount,
        zoom: this.renderer.rig.zoomLevel,
        quality: this.renderer.currentQuality,
        autoQuality: this.autoQuality,
        intensity: this.sim.world.director.intensity,
        phase: this.sim.world.director.phase,
      },
    });
  }
}
