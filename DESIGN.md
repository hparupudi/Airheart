# Flight Lab workstation

Flight Lab is a local air traffic research simulator. Analysts can compare the recorded Atlanta Center day with a verified simulation, or advance a national scenario and apply modeled maneuvers. Neither environment connects to aircraft or operational ATC.

## Layout and navigation

Use one continuous work surface. The chart, event log or traffic roster fills the available area. A thin, draggable separator sets the balance between the working list and contextual inspector. Avoid dashboard cards, oversized totals, floating information panels, decorative badges, gradients, glow and glass effects.

```
48 px   Flight Lab   Environment   Six navigation links    Connection
        Workspace tools and filters
        Map or scrollable table             | Flight or comparison
                                            | Aligned measurements
                                            | Profile and instructions
        Playback controls and environment-specific time controls
30 px   Playback state    UTC date    Environment    Selection    Research notice
```

Navigation uses real hash links with browser history and an indicated current page. Preserve the active tab when switching environment. Each environment loads its own scenario, playhead, selection and filters. Within that environment tabs use a single simulation instance. Switching environments reloads the destination. Export any national run to keep a record before leaving it.

| Workspace | Atlanta Center | National Airspace |
| --- | --- | --- |
| Airspace | ADS-B, simulation and split maps, airport movements, flight profiles and presentation | Simulated and split charts, map layers, recorded gaps, route and flight detail |
| Traffic | Search segments, filter by simulated state, inspect paired telemetry | Filter roster, inspect modeled paths and locate flights |
| Conflicts | Open sampled aircraft pairs at onset, compare rates and solver stages | Review predicted pairs, closest approach and run history |
| ATC Instructions | Inspect time-ordered messages and Luna decisions by facility, result and aircraft | Filter projected maneuvers, review, apply and inspect instruction history |
| Simulation | Review full-day totals and plans, inspect controller runs, requests and FAA references, prepare or stop escalations | Configure playback and providers, inspect data and import snapshots |
| Analytics | Review baseline metrics, matched-track benchmark and CSV, inspect closest approaches and score paired trials | Inspect comparison, outcomes, fuel and arrival measures, export a run |

## Typography and dimensions

Self-host IBM Plex Sans and IBM Plex Mono. UI, navigation, labels and regular copy use Sans at 13 px. Panel headings use 13 px semibold and workspace titles use 22 px semibold. Reserve 11–12 px for secondary annotations. Use Mono for callsigns, timestamps, coordinates and compact flight data. Use tabular numerals for changing quantities. Give labels left alignment and comparable values right alignment. Use UTC and show units such as ft, kt, NM, degrees, seconds and kg.

Use a 4 px grid with 8 px gaps, 12–16 px group padding and 16–24 px margins. Standard controls are 30–32 px tall with 4 px corners. Use 14–16 px local Lucide icons. Use one-pixel rules and shared CSS tokens from public/ztl/view.css. Keep desktop navigation and status visible. Stack inspectors and allow local horizontal table scrolling on narrow displays.

## Color and status

| Role | Value | Application |
| --- | --- | --- |
| Background | #101317 | Work area |
| Primary panel | #171B21 | Inspector and navigation |
| Elevated | #1E232B | Controls and table headers |
| Hover | #252C35 | Interactive surfaces |
| Border | #2C333D | Panel and row separators |
| Text | #E5E9EF | Primary information |
| Secondary | #9CA8B5 | Units, dates and supporting notes |
| Selection | #82B5D8 | Focus, interactive links, ADS-B series |
| Normal | #72B69A | Connected, playing, verified actions and simulation series |
| Warning | #DBB16A | Paused, caution and selected radar data block |
| Critical | #E57373 | Disconnection or failed processing |

Always pair operational color with text, shape or a line pattern. The map uses heading-oriented symbols and the selected callsign with current altitude and groundspeed. Label recorded and simulated values separately. Distinguish predicted encounters from sampled proximity alerts, proposals from verified changes, and baseline estimates from playback telemetry. Keep research limitations visible. Provider charges require explicit action.

## Interaction and rendering

Adapt the shadcn table pattern to a native table, scroll container, sticky header, hover and selection. Use keyboard-operable splitters, semantic controls, visible focus and named dialogs. Allow selection through Traffic as an alternative to clicking a small symbol. Pan with arrows, zoom with plus or minus, and use Space for playback. Keep motion tied to playback. Include loading progress, recovery actions, empty states and textual server status. Never fill missing observations with invented values.

Keep controller polling independent from chart animation. Cache map geography and aircraft sprites, draw visible maps only and stop idle animation. Update changed text nodes in the visible roster and telemetry. Avoid replacing controls while a user is interacting with them.
