# Third-party notices

Ohmwerk contains the following parts written by others. They are included unchanged unless noted. Ohmwerk itself is licensed under the Apache License 2.0 (`LICENSE`, `NOTICE`).

| Part | Where | Version | License | Source |
|---|---|---|---|---|
| three.js | `three/` (build and selected examples, including `RoomEnvironment`) | r180 | MIT, Copyright 2010–2025 Three.js Authors | https://threejs.org, https://github.com/mrdoob/three.js |
| uPlot | `public/vendor/uplot/` (`uPlot.iife.min.js`, `uPlot.min.css`, `LICENSE`), oscilloscope and Bode plots of the simulation | 1.6.32 | MIT, Copyright (c) 2022 Leon Sorokin | https://github.com/leeoniya/uPlot |
| Lucide icons | `public/symbole.js` (SVG paths) | not recorded | ISC (Lucide Contributors; parts derived from Feather, MIT) | https://lucide.dev |
| Inter (typeface) | glyph outlines embedded as geometry in component models (`bauteile/modelle/`, silkscreen and package markings) | as shipped with Blender 5.2 | SIL Open Font License 1.1, Copyright The Inter Project Authors | https://rsms.me/inter, https://github.com/rsms/inter |
| Studio light (`public/studio-licht.hdr`) | `public/studio-licht.hdr` (256 × 128 Radiance RGBE in the public export) | – | Apache License 2.0 in the public distribution (procedurally generated 3-point studio environment; replaces an internal 1024 × 512 HDR whose external origin was not recorded) | own procedural generation |

Rust crates fetched by Cargo during `npm run einrichten` (pinned in `feldbuch/Cargo.lock`, not vendored in the source tree; `ohmwerk-kern` has no external crate dependencies):

| Crate | Used by | License | Source |
|---|---|---|---|
| `serde`, `serde_derive`, `serde_core` | `feldbuch/` | MIT OR Apache-2.0 | https://github.com/serde-rs/serde |
| `serde_json`, `itoa`, `ryu`, `memchr` | `feldbuch/` | MIT OR Apache-2.0 (`memchr`: Unlicense OR MIT) | https://github.com/serde-rs/json |
| `toml`, `toml_parser`, `toml_writer`, `toml_datetime`, `serde_spanned`, `winnow`, `indexmap`, `equivalent`, `hashbrown` | `feldbuch/` | MIT OR Apache-2.0 | https://github.com/toml-rs/toml |
| `proc-macro2`, `quote`, `syn`, `unicode-ident` | `feldbuch/` (build macro) | MIT OR Apache-2.0 | https://github.com/dtolnay/syn |

Standalone packages built from this engine add:

| Part | Where | License | Source |
|---|---|---|---|
| Node.js | Mac app `Contents/Resources/node/`, Windows `node\node.exe` | MIT (license file is copied into the package) | https://nodejs.org |
| Microsoft WebView2 SDK | Windows package (`Microsoft.Web.WebView2.*.dll`, `WebView2Loader.dll`) | Microsoft license, `LICENSE.txt` from the NuGet package is copied into the package | https://www.nuget.org/packages/Microsoft.Web.WebView2 |
| Inno Setup | builds the Windows installer, not shipped inside the app | Inno Setup License | https://jrsoftware.org/isinfo.php |

Component models and trademarks:

| Part | Where | License | Source |
|---|---|---|---|
| Ohmwerk component models (ESP32-S3-DevKitC-1 v1.1, ESP32-S3-DevKitC-1 N16R8 2×USB-C PCB & U.FL, round TFT GC9A01) | `bauteile/modelle/`, built by the Blender scripts in `modelle/blender/` | Apache License 2.0, Copyright 2026 Kaiser Hadi | Own work; dimensions and pin positions measured from manufacturer datasheets, dimension drawings and physical modules (`docs/MODELLE.md`) |
| Bundled electronic component models (22 component types, 35 `.glb` files) | `bauteile/modelle/Elektronik/` in the public export (optional local override in `assets/`) | Apache License 2.0, Copyright 2026 Kaiser Hadi | Own work created in Blender with verified dimensions and anchor points (`bauteile/modelle.json`, `docs/MODELLE.md`) |

**Trademark notice:** Manufacturer names, chip designations, part numbers, markings and logos appearing on 3D component models or in the component catalog (`bauteile/katalog.json`) are the property of their respective owners. They are included solely for accurate visual and technical identification of real-world electronic parts. Under Section 6 of the Apache License 2.0, no license or endorsement under any third-party trademark is granted or implied.
