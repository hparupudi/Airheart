# Flight Lab frontend

Read DESIGN.md, README.md and ZTL.md before changing the interface. Both environments share public/workspace.js and use native ES modules, CSS, local fonts, SVG symbols and canvas. Preserve a dependency-free local start. Keep shared tokens in public/ztl/view.css and reusable UI behavior in the workspace modules.

- Keep all six views on the same replay instance. Preserve selection, filters, UTC, map bounds and speed across navigation. Use Airspace, Traffic, Conflicts, ATC Instructions, Simulation and Analytics in that order. Keep each simulator’s data and clock independent.
- Never substitute synthetic values for missing data. State the track source, units, coverage and limits of comparisons. Keep research warnings and explicit consent for paid provider calls. Never expose credentials or saved request data in fixtures.
- Keep rendering separate from sampling, planning, verification and server logic. Avoid polling the DOM or rebuilding lists on frame ticks. Stop idle animation and omit hidden maps.
- Use local IBM Plex Sans and IBM Plex Mono, neutral contiguous panels, 4 px corners, 48 px navigation, 30 px status and operational logs. Avoid gradients, glows and decorative cards.
- Use semantic controls, keyboard alternatives, visible focus, readable contrast, non-color status cues and actionable loading, empty and failure states.
- Run npm test and syntax checks for edited modules. Inspect the running UI in Playwright at 1280×800, 1440×900 and 1920×1080, including dense and empty results. Check browser console and network activity. Exercise playback, selection and transitions between views without submitting paid jobs.
