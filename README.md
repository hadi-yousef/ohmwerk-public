# Ohmwerk

Ohmwerk is a local 3D electronics workbench for breadboard, perfboard, stripboard, PCB and enclosure builds. Place verified components from the catalog or your own library, route jumper wires with automatic collision-free 3D pathfinding, solve DC circuits step by step with a Rust calculation core (nodal analysis, Ohm's and Kirchhoff's laws), simulate circuits like SPICE (operating point, DC sweep, transient and AC analysis, ICs as equivalent circuits from their datasheets), compare calculated values against real multimeter measurements, and generate step-by-step wiring documentation and schematics. On perfboards, stripboards and PCBs, wires can run on the component side or on the solder side.

Humans and AI agents (Claude Code or Codex) work live on the same circuit in both directions, with per-part conflict detection, undo/redo history and permission cards for sensitive actions.

<p align="center">
  <a href="docs/medien/ohmwerk-demo.mp4"><img src="docs/medien/ohmwerk-demo-vorschau.webp" width="880" alt="Ohmwerk demo: wires on the solder side of a perfboard, then an NE555 timer simulated in the time domain with oscilloscope and potentials"></a>
  <br>
  <a href="docs/medien/ohmwerk-demo.mp4"><b>▶ Overview (1:13, narrated)</b></a> · <a href="docs/medien/ohmwerk-agent-chat-555.mp4"><b>▶ Agent chat: 555 blinker (2:17, narrated)</b></a> · <a href="docs/medien/ohmwerk-agent-chat.mp4"><b>▶ Agent chat with Claude Code (1:49)</b></a>
</p>

## Highlights

- **3D workbench** for breadboard, perfboard, stripboard, PCB and enclosure, with component models at 1:1 scale in millimetres and one anchor per pin.
- **Wire routing** around all bodies on a 1.27 mm grid; on perfboards, stripboards and PCBs also on the solder side.
- **DC calculation with working**: nodal analysis, Ohm's and Kirchhoff's laws, every value with its source (datasheet, marking, measurement, catalog, assumption).
- **Simulation like SPICE** in a Rust core: operating point, DC sweep, transient and AC analysis (Bode); diodes, transistors and MOSFETs with values from their datasheets (SPICE parameters where the catalog has them), ICs as equivalent circuits from their datasheets; oscilloscope with cursors, current flow and potentials in 3D.
- **Build documentation**: step-by-step wiring sequence with marked wire ends, schematic sheet, bill of materials and your own measurements next to the calculated values.
- **Humans and AI agents** (Claude Code or Codex) work on the same build, with per-part conflict detection and undo.
- **Runs locally**: no account, no cloud service, Apache License 2.0.

## Agent chat

| | |
|---|---|
| [![Scripted agent chat demo: an NE555 LED blinker built step by step on a breadboard, with the agent's summary in the chat](docs/medien/agent-chat-555.png)](docs/medien/ohmwerk-agent-chat-555.mp4) | [![Claude Code in the Ohmwerk agent chat: its answer with the calculated LED current next to the perfboard build](docs/medien/agent-chat.png)](docs/medien/ohmwerk-agent-chat.mp4) |
| **[▶ Scripted demo, narrated (2:17, MP4)](docs/medien/ohmwerk-agent-chat-555.mp4)**: the agent builds an NE555 LED blinker step by step, with eight parts, fifteen wires, a circuit check and a 6 s transient simulation; afterwards the LED blinks in 3D as the simulation time runs. The agent's replies are prepared; every tool call runs for real in Ohmwerk. | **[▶ Claude Code, real run (1:49, MP4)](docs/medien/ohmwerk-agent-chat.mp4)**: Claude Code gets a request in the chat, asks before its first change, places a red LED, a 470 Ω resistor and a 9 V battery on a perfboard, routes three wires on the solder side and calculates the LED current (15.1 mA) with its working. The agent uses only the app's own tools. Waiting times are sped up in the video. |

## Screenshots

| | |
|---|---|
| ![NE555 astable on a breadboard: transient simulation with oscilloscope, potentials and model per part](docs/medien/ne555-simulation.png) | ![Perfboard seen from below: three wires on the solder side](docs/medien/lochraster-unten.png) |
| **Simulation**: NE555 astable on a breadboard, time domain with oscilloscope, potentials on the wires and the model used for each part | **Solder side**: wires underneath a perfboard, calculated like wires on the component side |
| ![Step-by-step wiring documentation of the NE555 build](docs/medien/ne555-doku.png) | ![Schematic sheet of the NE555 build in light mode](docs/medien/ne555-schaltplan-hell.png) |
| **Docs**: wiring sequence step by step, wire ends marked in 3D, checkable list and schematic next to it | **Schematic**: generated schematic sheet, here in light mode |

Screenshots and videos use the built-in demo with sample data (`node werkzeuge/demo.mjs`). The narrated videos have an English AI voice and burned-in English subtitles.

## Areas

| Area | Shortcut | Purpose |
|---|---|---|
| Workbench (`Werkbank`) | ⌘1 | Interactive 3D breadboard and circuit stage, component placement, wire routing (on perfboards and PCBs also on the solder side), live DC calculation, simulation with oscilloscope and Bode plot, collision and bend checks |
| Builds (`Aufbauten`) | ⌘2 | All circuits with auto-rendered preview thumbnails, project grouping, status and search across parts, pins and nets |
| Docs (`Doku`) | ⌘3 | Auto-generated, editable build documentation: step-by-step wiring sequence (`00` components first, then wire by wire with highlighted endpoints, X-ray view, zoom and checkable wiring list), schematic sheet, bill of materials, measurements, images and notes |
| Library (`Bibliothek`) | ⌘4 | Verified component catalog (with datasheet sources), custom user-defined component types (`bibliothek/typen.json`), optional local inventory (`bibliothek/inventar.json`) and 3D model stage |
| Reports (`Berichte`) | ⌘5 | Measurement protocol (measured vs. calculated values) and verified findings (`Erfahrungen`) |
| Assets | ⌘7 | Local 3D models and media files |
| Agents (`Agenten`) | ⌘9 | Live overview of agent sessions working on the project |

## Requirements

- **Node.js 22** or newer (zero npm dependencies).
- **Rust (`cargo`)** to build the local calculation and simulation core (`kern/`) and TOML reader (`feldbuch/`).
- Optional: **Claude Code** or **Codex** for the built-in agent chat; **Google Chrome** for headless screenshots, browser tests and schematic PDF export; **Xcode Command Line Tools** on macOS to build the native Mac app wrapper (`app/`).

## Quick start

```bash
npm run einrichten              # fetches pinned Cargo crates (if needed) and builds both Rust binaries
npm start                       # starts Ohmwerk at http://localhost:4500/app/
```

Other useful commands:

```bash
npm test                        # runs unit and server tests (isolated temp directories, no window)
npm run check                   # full verification suite (syntax, tool coverage, Rust tests, browser & server checks)
node werkzeuge/demo.mjs         # starts a demo instance with sample data on a free port
sh app/bauen.sh                 # builds the macOS app bundle into app/build/
```

## Local data & configuration

Ohmwerk runs completely locally without accounts, cloud services or hardcoded paths:

- User builds, custom library types, local inventory and exports live inside the project data folders (`lager/`, `bibliothek/`, `assets/`, `ausgabe/`) or under `ENGINE_DATEN` (for the packaged macOS app: `~/Library/Application Support/Ohmwerk`).
- Optional paths (custom `cargo` binary, external datasheet folder, custom builds directory) can be configured in `~/.config/ohmwerk/einstellungen.json` (or `OHMWERK_EINSTELLUNGEN`); see [`einstellungen.beispiel.json`](einstellungen.beispiel.json).

## Documentation

- [`LIESMICH.md`](LIESMICH.md) — detailed German guide
- [`docs/STANDARDS.md`](docs/STANDARDS.md) — architecture, data flow and technical standards
- [`kern/VERTRAG.md`](kern/VERTRAG.md) — Rust DC solver contract, component models and test cases
- [`kern/RECHENWERK.md`](kern/RECHENWERK.md) — SPICE-like simulation: modified nodal analysis, Newton iteration, transient and AC analysis, device models, ICs as equivalent circuits
- [`docs/PRUEFSKRIPT.md`](docs/PRUEFSKRIPT.md) — netlist checker: SPICE netlists with catalog parts, simulation, target values and scoring (`werkzeuge/pruefskript.mjs`)
- [`docs/AUFBAU.md`](docs/AUFBAU.md) — build JSON format, catalog rules and bent-lead geometry
- [`docs/MODELLE.md`](docs/MODELLE.md) — 3D component models, dimensions and anchor verification
- [`docs/ASSETS.md`](docs/ASSETS.md) — rules for 3D component models (dimensions with sources, anchors, checks)
- [`docs/SCHALTPLAN.md`](docs/SCHALTPLAN.md) & [`docs/SCHALTPLAN-NORMEN.md`](docs/SCHALTPLAN-NORMEN.md) — schematic layout and symbol conventions
- [`docs/BEFEHLE.md`](docs/BEFEHLE.md) — CLI reference

## License

Licensed under the **Apache License, Version 2.0** — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). Third-party components and trademark notices are documented in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
