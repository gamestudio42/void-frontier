# Changelog

## Unreleased: towards 1.0

Everything since 0.96, from the AAA review of the game: the first minutes and flight feel, deeper mining, combat and contracts, a goal ladder, incidents, elites and sector bosses, an art pass, radio chatter, photo mode, accessibility and touch controls. Newest first.

### Fixes

- Saves move to format 9; older saves load and start with no career, beaten bosses or pilot memories.
- The main menu says how the web page counts visits.
- The Photo mode button is in the pause menu, where it works, instead of the main menu.
- The first lesson of the guided flight ("burn to 20 m/s") no longer completes by itself on the speed the launch leaves behind; it waits for your own burn.

### Touch controls and a portrait layout

- On a phone or tablet, on-screen sticks and buttons fly the ship: drag to thrust and steer, hold to brake, fire, mine and boost, tap for scan, dock, target, fleet, cruise and pause. The tutorial and tips name these controls.
- In portrait the title, flight mode, credits and hull no longer cover the ship, and the tutorial no longer hides the speed.

### Web build

- The web build counts page views with GoatCounter, a counter that sets no cookies. The desktop app does not load it.

### Photo mode and accessibility

- Photo mode (F9, or Photo mode in the pause menu): the game pauses, the HUD disappears, and you fly a free camera with WASD, turn with Q and E, tilt with R and F, zoom with the wheel. Enter saves the picture as a PNG; H hides the help.
- Colour-blind correction in Settings, for protanopia, deuteranopia and tritanopia. It adjusts the whole screen, so resources, factions, tracers and markers stay distinct.
- Radio chatter can be turned off in Settings.

### Radio chatter and fleet stories

- The cast now talks in flight: Dispatch, Cmdr. Oyelaran, the Ferrum foreman and Kess Varo call incidents, contacts, bosses, elites, a full hold and promotions, and greet you in each sector, with their portrait under the mission card.
- Your hired pilots remember the fights you share: when you save them, and the bosses and elites you bring down together. They thank you on the radio, and bring it up when they fly out with you again.

### Art pass, part four

- Asteroids have finer, rockier surfaces up close.
- A scanner pulse now lights up the ore veins of the rocks it reads, in the ore's colour, pulsing until the reading fades.

### Art pass, part three

- Docking bays are no longer bare boxes: ribbed walls with light panels in the station's colours, a painted landing pad with chevrons pointing in, gantries, clamps, a lit control gallery, a crane and cargo, and beacon posts at the entrance.

### Art pass, part two

- The last five ships that were still boxes now have real models: the patched, lopsided Jackal pirate, the Mule container hauler, the Prospector with its cutting arms, the needle-nosed Lancer fighter and the Magpie salvager with its claw and crane.

### Art pass, part one

- Planets have stormy, turbulent bands, a drifting cloud deck and an atmosphere that glows on the sunlit side; the Industrial Belt and Anomaly Zone planets have rings.
- Each sector has its own colour grade: clear blue at Outpost Alpha, smoggy amber in the Industrial Belt, red haze in Pirate Territory, violet in the Anomaly Zone, cold and grey in the Graveyard, harsh orange in Ember Reach.
- A new art bible (`docs/ART_BIBLE.md`) sets the palette, shapes and materials for the rest of the art pass.

### Sector bosses

- Every sector past Outpost Alpha now has a boss in its lair, marked on screen: the Quarry Ram in the Industrial Belt, the Gravewell Hound in the Anomaly Zone, the Scrap Leviathan in the Graveyard and the Furnace in Ember Reach.
- Bosses shrug off most of your fire until you find their weak moment: make the Ram crash into a rock, lure the Hound near the gravity well's core, kill the Leviathan's escorts, or strike the Furnace while its guns cool down. A bar at the bottom of the screen shows its hull, its phases and a hint.
- As they lose hull they call for help and fight harder. Beating one pays a big bounty, merit and salvage, and it comes back after a while.

### Elite pirates

- Pirate leaders can now be elites, more often in the dangerous sectors: armored, swift, regenerating, overcharged, volatile (it blows up when it dies) or relentless (never runs). In the Graveyard and Ember Reach they have two.
- An elite is bigger, has a violet shield, shows a ◆ marker on screen once your sensors see it, and the target panel lists what makes it dangerous.
- Bringing one down pays a bounty for each affix, extra merit and extra salvage.

### In-flight incidents

- Space is less quiet between fights. After a calm spell the sector throws something at you: a distress call (survivors to rescue for credits and cargo, or a pirate trap), a micrometeor storm crossing your path, a solar flare that knocks out shields unless you hide behind a big rock or a station, or a wreck with a failing reactor spilling salvage before it blows.
- A panel under the radar names the incident, says what to do and counts down; calls and wrecks get a marker. Incidents never start during a fight, and a peak is followed by a breather.
- Dying to a storm or a blast now says so on the wreck screen.

### Pilot rank, licences and station stakes

- A new Career tab at every station. Finished jobs, pirates destroyed, discoveries, story missions and sales earn merit, which raises your rank from Drifter to Frontier Legend. Each rank pays a bonus, and some let you hold more contracts or see more jobs.
- Licences for freight, mining, salvage and combat pay 20% more on their kinds of job; the combat licence also pays a bounty on every pirate. Each needs a rank.
- Invest in a station for cheaper repairs and fuel there, more jobs on its board, elite jobs whatever your standing, and dividends paid when you dock.

### Job conditions and named clients

- Some contracts now come with a condition and pay more for it: fragile cargo (keep it under 2 g: no boosting, no dashes, no bumps; you are paid for what arrives intact), volatile cargo (one hard bump or hull hit and it blows up in your hold), rush jobs with half the time, and no-brake runs with a bonus if you never touch the brake.
- Eight named clients post jobs of their own on the boards, each with their own kind of work and condition. The more jobs you do for one, the more they pay.
- The tracker shows fragile cargo's condition and the g you are pulling, and a tip warns you before the crates crack.

### Module verbs and tiers

- The afterburner now dashes on 1: an instant kick along the stick, or straight ahead.
- Countermeasures throw chaff on 2: every missile homing on you loses its lock.
- New EMP projector, on 3: strips nearby pirate shields and jams their guns for a few seconds, at the cost of half your own shield.
- Each comes in Mk I, II and III. A higher tier goes in over the lower one and trades it in; Mk III needs standing with the faction that sells it.
- Fitted modules show on your ship, bigger with each tier, and glow while they are ready. A bar above the scanner shows each verb recharging.
- Outpost Alpha now sells the afterburner. On a gamepad the d-pad fires the verbs.

### Pirate archetypes and morale

- Pirates fight in different ways: skirmishers circle, brawlers try to ram you, kiters fire missiles from long range. The target panel says which one you face.
- Groups fly as squads behind a leader; kill the leader and the rest lose heart.
- Pirates break under fire: they run and regroup later, or surrender. Board a surrendered ship for a ransom.

### Fracture mining

- Rocks have a rich vein: scan to see it as a bright arc, and cut from that side for about twice the ore you get anywhere else.
- The laser heats the rock. Keep the heat in the sweet spot (shown around the rock and in the HUD) by pulsing the laser; too hot and the rock cracks into drifting fragments, losing a quarter of its ore.
- Exotic rocks are volatile: overheat one and it explodes.
- The camera moves in while you mine.

### First sortie

- A new game launches you out of the bay with a short camera pull-out instead of opening on the contract board.
- No pirates around while you learn; the fight lesson sends a single raider your way, and the sector's pirates return after the lessons.
- The brake is taught right after your first burn.
- Contextual tips at the moment you need them ("closing fast on something: hold Space to brake!"), at most three times each; they can be turned off in the settings.

### Audio

- Adaptive music: drone, pad, bass pulse, drums and brass come in as danger grows and fall back after the fight.
- Explosions in layers (crack, body, debris, long rumble) with a space reverb; hits on a hull ring like struck plate; shields shimmer.
- Big moments (explosions, hits on you, jumps, story beats) briefly duck the music.
- Distant sounds are quieter and duller; firefights no longer pile up into a buzz, and the mix no longer clips.
- Boost whines, thrusters change colour with how hard they push, docking clamps clank.

### Gamepad

- Play with a controller: left stick to fly, right stick to aim, RT/LT to fire, LB to mine, B to brake, A to dock or jump, Y to cruise, RB for the next target.
- Menus and station panels work with the d-pad and A; B goes back.
- Prompts, the HUD and the tutorial name controller buttons while you use one, and keys again when you touch the keyboard.
- Controller vibration on hits, kills and death (a setting).

### Cruise

- Cruise autopilot: point the cursor at a station, gate or waypoint and press J. The ship burns, coasts, flips and brakes on its own thrusters, steers round rocks and stops at the bay's approach lane or in the gate ring. Any flight key takes control back; a pirate closing in drops it.
- Before you press J, the destination it would pick is tagged on screen; while it flies, a dashed course and a panel show where and what it is doing.
- Dots ahead of the ship mark where it will be over the next five seconds.

### Impact

- Bumps teach before they kill: the shield takes most of a collision and a scrape costs little; a crash at speed still hurts.
- A shield taking a collision flares blue and crackles; only hull damage flashes the screen red.
- Longer, thicker tracers and a white-hot flash where rounds hit the hull.
- Your kills land: a short hold, a moment of slow motion, a gold ring and a kick.
- When the stop point is off screen, a red chevron on the edge shows where and how far.

### First minutes

- The hull bar shows again on the ship and target panels (a shipyard style was hiding it).
- A browser without WebGL gets a message instead of a black screen.
- The docking checklist appears only when you approach the bay.
- New games start with flight assist on (a setting); the first flight teaches Newtonian flight by switching it off.
- The first flight no longer asks again for what you already did (scan, mine, dock, fight, fleet).
- Pirates far off are not targeted on their own; the gate patrol at the Outpost sits further out.
- The mining laser shows a faint line and a notice when it touches no rock, and no longer hides the rock it cuts.
- The destroyed card says what broke the ship: who shot it, what it hit and how fast.
- The camera keeps your ship readable at speed and in fights.

## 0.96.0: look and feel

- Lighter flight HUD with arcs around the ship; press I for every readout.
- Closer camera, giant structures, and a sky, light and mood for each sector.
- More detailed hulls, missile smoke, staged explosions, a new jump effect.
- Station panel beside the ship; portraits on mission briefings.
- Aim at a system with T, then board disabled pirates with F.

## 0.95.0: release candidate

- Campaign of 15 missions with a choice that changes the ending.
- Weapons: gatling, railgun, homing missiles; refit each mount at a station.
- Hulls: Bulwark frigate and Magpie salvager. Four new modules.
- Contracts: salvage, patrol and recon. Sectors: the Graveyard and Ember Reach, with their own rules.
- Music follows the moment; rebindable keys, text size, reduced flashes; longer tutorial.
- A tougher Dreadmaw, now with an escort and missiles.
- Save format 8 with migration.

## 0.7.1: polish

- Medium graphics quality is now faster than high on ordinary screens; first frame rates measured on a real graphics chip (`docs/PERFORMANCE.md`).
- An ending card closes the campaign; the map marks the current mission's sector.
- Sounds for missions, the end of the story and fleet events.
- Hangar cards no longer stretch their rows; the menu no longer says "prototype".

## 0.7.0: campaign and content

- Campaign "The Bastion Signal": six missions ending with the Dreadmaw flagship.
- Bastion Watch, a military station of the new Frontier Guard, with its own hauler route.
- Higher hull prices, from measured income (`docs/BALANCE.md`).
- Fleet ships refuel and repair at every stop and survive rock grazes; haulers roll pirate risk once per sector.
- Save format 7 with migration.

## 0.6.0: autonomous fleet

- Hire pilots at station crew boards; wages every 5 minutes and a commission on sales.
- Orders for crewed ships: mine, trade or fly as a wingman; real in your sector, simulated elsewhere.
- Fleet panel (O), crew tab, fleet markers on radar, screen and map, fleet notices.
- Save format 6 with migration.

## 0.5.0: advanced sandbox

- Fleet and hangar: own several ships, each parked with its cargo, modules and damage.
- Shipyards at Outpost Alpha and Ferrum Refinery; buy, board and sell hulls.
- New hulls: Prospector miner (mining laser Mk II) and Lancer fighter (Ferrum standing).
- Save format 5 with migration.

## 0.4.0: dynamic universe

- Shared economy with production and consumption at every station.
- NPC haulers on three routes, real in your sector and simulated elsewhere; pirates hunt them.
- Seven economy events with news; escort contracts; reputation reacts to haulers.
- Save format 4 with migration.

## 0.3.0: depth

- Subsystem damage by hit position, with effects, smoke, alarms and repair.
- Factions with their own reputation, docking rules and gated equipment.
- Module slots, six new modules and resale.
- Save format 3 with migration.

## 0.2.0: spatial expansion

- Four sectors on a gate network: Outpost Alpha, Industrial Belt, Pirate Territory, Anomaly Zone.
- Jump gates, sector memory and a sector map.
- Ferrum Refinery (trade runs) and Black Harbour (pirate den), Marauder gunship.
- Gravity well with platinum and exotic matter; points of interest to discover.
- Contracts across sectors and stations; save format 2 with migration.

## 0.1.0: vertical slice

The MVP from the specification, built in seven milestones:

1. **Flight.** Newtonian flight on a fixed 60 Hz simulation: main, reverse, lateral and rotation thrusters, boost, fuel, mass, flight assist, brake, mouse steering, navigation HUD.
2. **Outpost Alpha.** A modular station, three asteroid fields with three rock types, continuous collision detection with damage, procedural visuals, radar.
3. **Combat.** Autocannons and a laser with heat and energy, predictive aim, shields, armour and hull, pirate raiders with physics-honest AI.
4. **Mining.** Scanner, mining laser, ore chunks and a tractor, a hold limited by mass and volume, salvage.
5. **Station economy.** Skill-based docking, a market priced by stock, repair, refuel, four upgrades, insurance.
6. **Contracts.** Deliveries, mining orders and bounties with deadlines, reputation and elite contracts.
7. **Polish.** Main menu, pause menu, versioned local saves, settings, procedural audio, guided first flight.
