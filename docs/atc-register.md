# Research coverage by source

The rows cover 94 sections, two appendices, 31 general duties and ten radar transfer paragraphs. Limited means a related research check exists. Unsupported means declared dependencies force review. Neither status certifies the full paragraph. See [implementation and results](atc-replay.md) and [machine-readable evidence](atc-requirements.json).

| BB | Engineering | Topic | Scope | Relevant module | Remaining work |
|---|---|---|---|---|---|
| 1-1 | P0 | Introduction | limited | profiles.js | Unverified notice effects and local exceptions |
| 1-2 | P1 | Terms of Reference | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 2-1 | P0 | General | limited | ledger.js | Lacks real facility automation, display annotations and local delegation |
| 2-2 | P0 | Flight Plans and Control Information | limited | ledger.js | No automatic route, vector, altitude or procedure authorization |
| 2-3 | P1 | Flight Progress Strips | limited | ledger.js | No automatic route, vector, altitude or procedure authorization |
| 2-4 | P0 | Radio and Interphone Communications | limited | ledger.js | No automatic route, vector, altitude or procedure authorization |
| 2-5 | P1 | Route and NAVAID Description | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 2-6 | P1 | Weather Information | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 2-7 | P1 | Altimeter Settings | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 2-8 | P2 | Runway Visibility Reporting- Terminal | unsupported | scope.js | Attach timestamped visibility reports to runway and sensor. |
| 2-9 | P2 | Automatic Terminal Information Service Procedures | unsupported | scope.js | Version terminal information and record receipt. |
| 2-10 | P1 | Team Position Responsibilities | limited | ledger.js | Facility checklist and staffing supplied externally |
| 3-1 | P2 | General | unsupported | scope.js | Track tower duties and ground coordination explicitly. |
| 3-2 | P3 | Visual Signals | unsupported | scope.js | Scope visual-signal channels for communication failures. |
| 3-3 | P2 | Airport Conditions | unsupported | scope.js | Version hazards and closures for each airport. |
| 3-4 | P3 | Airport Lighting | unsupported | scope.js | Represent lighting availability if modeled. |
| 3-5 | P2 | Runway Selection | unsupported | scope.js | Track runway configuration, winds and exceptions. |
| 3-6 | P2 | Airport Surface Detection Procedures | unsupported | scope.js | Distinguish surface surveillance tracks from simulator truth. |
| 3-7 | P2 | Taxi and Ground Movement Procedures | unsupported | scope.js | Represent taxi limits, hold-short points and crossing authority. |
| 3-8 | P2 | Spacing and Sequencing | unsupported | scope.js | Use traffic sequence and occupancy in spacing checks. |
| 3-9 | P2 | Departure Procedures and Separation | unsupported | scope.js | Check departure dependencies including wake and runway occupancy. |
| 3-10 | P2 | Arrival Procedures and Separation | unsupported | scope.js | Check arrival authorization, occupancy and missed approach events. |
| 3-11 | P3 | Helicopter Operations | unsupported | scope.js | Separate helicopter movement areas and procedures. |
| 3-12 | P3 | Sea Lane Operations | unsupported | scope.js | Identify seaplane operating areas. |
| 4-1 | P1 | NAVAID Use Limitations | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 4-2 | P0 | Clearances | limited | ledger.js | No automatic route, vector, altitude or procedure authorization |
| 4-3 | P1 | Departure Procedures | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 4-4 | P1 | Route Assignment | limited | ledger.js | No automatic route, vector, altitude or procedure authorization |
| 4-5 | P0 | Altitude Assignment and Verification | limited | ledger.js | No automatic route, vector, altitude or procedure authorization |
| 4-6 | P1 | Holding Aircraft | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 4-7 | P1 | Arrival Procedures | limited | ledger.js | No automatic route, vector, altitude or procedure authorization |
| 4-8 | P1 | Approach Clearance Procedures | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 5-1 | P0 | General | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 5-2 | P1 | Beacon/ADS-B Systems | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 5-3 | P0 | Radar Identification | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 5-4 | P0 | Transfer of Radar Identification | limited | ledger.js | Lacks real facility automation, display annotations and local delegation |
| 5-5 | P0 | Radar Separation | limited | probe.js | Wake-dependent minima, visual operations and procedural spacing unresolved |
| 5-6 | P0 | Vectoring | limited | ledger.js | No automatic route, vector, altitude or procedure authorization |
| 5-7 | P1 | Speed Adjustment | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 5-8 | P1 | Radar Departures | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 5-9 | P1 | Radar Arrivals | unsupported | scope.js | Evaluate arrival streams, runway dependencies and approach configuration. |
| 5-10 | P3 | Radar Approaches- Terminal | unsupported | scope.js | Gate radar approaches on service and equipment eligibility. |
| 5-11 | P3 | Surveillance Approaches- Terminal | unsupported | scope.js | Represent surveillance approach milestones if supported. |
| 5-12 | P3 | PAR Approaches- Terminal | unsupported | scope.js | Require precision approach radar data and service status. |
| 5-13 | P1 | Automation- En Route | limited | ledger.js | No live communications or inferred agreement |
| 5-14 | P2 | Standard Terminal Automation Replacement System (STARS)-Terminal | unsupported | scope.js | Track terminal display identity and automation status. |
| 6-1 | P1 | General | unsupported | scope.js | Create an explicit procedural mode with report timestamps. |
| 6-2 | P3 | Initial Separation of Successive Departing Aircraft | unsupported | scope.js | Model successive departure timing and route dependencies. |
| 6-3 | P3 | Initial Separation of Departing and Arriving Aircraft | unsupported | scope.js | Model inbound and outbound fix dependencies. |
| 6-4 | P3 | Longitudinal Separation | unsupported | scope.js | Calculate applicable longitudinal intervals from reports. |
| 6-5 | P3 | Lateral Separation | unsupported | scope.js | Represent protected routes and divergence evidence. |
| 6-6 | P3 | Vertical Separation | unsupported | scope.js | Model procedural vertical assignment and reports. |
| 6-7 | P3 | Timed Approaches | unsupported | scope.js | Track timed approach fix crossings. |
| 7-1 | P1 | General | limited | probe.js | Wake-dependent minima, visual operations and procedural spacing unresolved |
| 7-2 | P1 | Visual Separation | unsupported | scope.js | Require evidence of authorized visual separation and transition conditions. |
| 7-3 | P3 | VFR‐On‐Top | unsupported | scope.js | Model VFR-on-top authorization separately. |
| 7-4 | P2 | Approaches | unsupported | scope.js | Distinguish visual and contact approaches and their prerequisites. |
| 7-5 | P3 | Special VFR (SVFR) | unsupported | scope.js | Record special VFR requests and eligibility. |
| 7-6 | P2 | Basic Radar Service to VFR Aircraft- Terminal | unsupported | scope.js | Model basic radar service initiation and termination. |
| 7-7 | P3 | Terminal Radar Service Area (TRSA)- Terminal | unsupported | scope.js | Bound TRSA service by actual geometry and participation. |
| 7-8 | P2 | Class C Service- Terminal | unsupported | scope.js | Represent Class C boundaries and applicable services. |
| 7-9 | P1 | Class B Service Area- Terminal | unsupported | scope.js | Track Class B shelves and explicit authorization where needed. |
| 8-1 | P3 | General | unsupported | scope.js | Isolate oceanic rule profiles from domestic cases. |
| 8-2 | P3 | Coordination | unsupported | scope.js | Require oceanic boundary coordination records. |
| 8-3 | P3 | Longitudinal Separation | unsupported | scope.js | Model oceanic longitudinal evidence. |
| 8-4 | P3 | Lateral Separation | unsupported | scope.js | Represent oceanic lateral navigation capability. |
| 8-5 | P3 | Offshore/Oceanic Transition Procedures | unsupported | scope.js | Handle offshore transition points and service changes. |
| 8-6 | P3 | Separation from Airspace Reservations | unsupported | scope.js | Account for active reserved airspace. |
| 8-7 | P3 | North Atlantic ICAO Region | unsupported | scope.js | Gate North Atlantic rules by region. |
| 8-8 | P3 | Caribbean ICAO Region | unsupported | scope.js | Gate Caribbean procedures by region. |
| 8-9 | P3 | Pacific ICAO Region | unsupported | scope.js | Gate Pacific procedures by region. |
| 8-10 | P3 | North American ICAO Region | unsupported | scope.js | Model North American oceanic applicability. |
| 9-1 | P2 | General | unsupported | scope.js | Recognize flight-inspection requests and handling. |
| 9-2 | P2 | Special Operations | unsupported | scope.js | Track special mission types and handling authority. |
| 9-3 | P1 | Special Use, ATC-Assigned Airspace, and Stationary ALTRVs | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 9-4 | P2 | Fuel Dumping | unsupported | scope.js | Track fuel dumping reports and affected traffic. |
| 9-5 | P3 | Jettisoning of External Stores | unsupported | scope.js | Represent external-store hazards when modeled. |
| 9-6 | P3 | Unmanned Free Balloons | unsupported | scope.js | Capture balloon reports and uncertainty. |
| 9-7 | P2 | Parachute Operations | unsupported | scope.js | Represent parachute activity volumes and windows. |
| 9-8 | P3 | Unidentified Anomalous Phenomena (UAP) Reports | unsupported | scope.js | Track anomalous reports without assuming identity. |
| 10-1 | P0 | General | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 10-2 | P1 | Emergency Assistance | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 10-3 | P1 | Overdue Aircraft | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 10-4 | P1 | Control Actions | limited | ledger.js | No live communications or inferred agreement |
| 10-5 | P2 | Miscellaneous Operations | unsupported | scope.js | Route special emergency information to designated roles. |
| 10-6 | P3 | Oceanic Emergency Procedures | unsupported | scope.js | Isolate oceanic emergency cases. |
| 10-7 | P3 | Ground Missile Emergencies | unsupported | scope.js | Represent specialized notification chains only in supported scenarios. |
| 11-1 | P2 | General | unsupported | scope.js | Separate flow restrictions and metering from tactical conflict avoidance. |
| 12-1 | P3 | General Control | unsupported | scope.js | Separate Canadian jurisdiction and procedures. |
| 13-1 | P0 | ERAM - En Route | limited | causal.js | Only short vertical trial branches, no operational probe service |
| 13-2 | P3 | ATOP - Oceanic | unsupported | scope.js | Isolate oceanic decision-support capabilities. |
| 14-1 | P2 | Terminal Procedures for Issuing Automated Clearances | unsupported | scope.js | Model terminal automated clearance delivery and fallback. |
| 14-2 | P2 | En Route Controller Pilot Data Link Communications (CPDLC) - Domestic | unsupported | scope.js | Track domestic data-link authority, timeout and voice fallback. |
| 14-3 | P3 | Oceanic controller–pilot data link communications | unsupported | scope.js | Separate oceanic data-link authority and connection lifecycle. |
| A | P1 | Standard Operating Practice (SOP) for the Transfer of Position Responsibility | limited | ledger.js | Facility checklist and staffing supplied externally |
| B | P1 | Weather deviations near active special activity airspace | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 2-1-1 | P1 | Service objectives | limited | ledger.js | No automatic danger determination, radio transmission or clearance recovery |
| 2-1-2 | P0 | Duty priority | limited | ledger.js | No automatic danger determination, radio transmission or clearance recovery |
| 2-1-3 | P1 | Procedural preference | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 2-1-4 | P1 | Operational priority | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 2-1-5 | P1 | Urgency | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 2-1-6 | P0 | Safety alerts | limited | ledger.js | No automatic danger determination, radio transmission or clearance recovery |
| 2-1-7 | P0 | Equipment malfunction | limited | ledger.js | No automatic danger determination, radio transmission or clearance recovery |
| 2-1-8 | P0 | Minimum fuel | limited | ledger.js | Delay exposure is event-driven, no endurance prediction |
| 2-1-9 | P1 | Essential flight information | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 2-1-10 | P1 | Navigation aid malfunction | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 2-1-11 | P3 | MARSA | unsupported | scope.js | Require explicit authorized military separation arrangements. |
| 2-1-12 | P3 | Military procedures | unsupported | scope.js | Gate military procedures on applicable authority and operation. |
| 2-1-13 | P1 | Formation flights | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 2-1-14 | P0 | Airspace coordination | limited | ledger.js | Affected positions and entry are explicit inputs, no sector inference |
| 2-1-15 | P0 | Control transfer | limited | ledger.js | Affected positions and entry are explicit inputs, no sector inference |
| 2-1-16 | P1 | Surface areas | unsupported | scope.js | Coordinate surface-area entry with responsible tower and communications state. |
| 2-1-17 | P0 | Radio communications | limited | ledger.js | No live communications or inferred agreement |
| 2-1-18 | P1 | Operational requests | limited | applicability.js | No authoritative aid database, SOP, release service or weather routing |
| 2-1-19 | P1 | Wake turbulence | limited | probe.js | Wake-dependent minima, visual operations and procedural spacing unresolved |
| 2-1-20 | P1 | Wake cautions | limited | probe.js | Wake-dependent minima, visual operations and procedural spacing unresolved |
| 2-1-21 | P1 | Traffic advisories | limited | ledger.js | No automatic danger determination, radio transmission or clearance recovery |
| 2-1-22 | P2 | UAS reports | unsupported | scope.js | Track reported UAS activity with location, time and distribution. |
| 2-1-23 | P2 | Bird activity | unsupported | scope.js | Represent time-limited bird reports and relevant recipients. |
| 2-1-24 | P1 | Position relief | limited | ledger.js | Facility checklist and staffing supplied externally |
| 2-1-25 | P3 | Gear reminder | unsupported | scope.js | Limit gear reminders to applicable operation types. |
| 2-1-26 | P1 | Supervisor notification | limited | ledger.js | No real sensor validation, supervisory service or emergency classification |
| 2-1-27 | P2 | Possible pilot deviation | unsupported | scope.js | Separate suspected deviation review from a confirmed finding. |
| 2-1-28 | P0 | TCAS response | limited | ledger.js | No automatic danger determination, radio transmission or clearance recovery |
| 2-1-29 | P0 | RVSM capability | limited | probe.js | Wake-dependent minima, visual operations and procedural spacing unresolved |
| 2-1-30 | P0 | Terrain warning response | limited | ledger.js | No automatic danger determination, radio transmission or clearance recovery |
| 2-1-31 | P2 | Blue Lightning | unsupported | scope.js | Route a simulated sensitive report to the supervisor with minimal disclosure. |
| 5-4-1 | P0 | Scope | limited | ledger.js | Lacks real facility automation, display annotations and local delegation |
| 5-4-2 | P0 | Transfer terminology | limited | ledger.js | Lacks real facility automation, display annotations and local delegation |
| 5-4-3 | P0 | Identification methods | limited | ledger.js | Lacks real facility automation, display annotations and local delegation |
| 5-4-4 | P1 | Traffic coordination | limited | ledger.js | Affected positions and entry are explicit inputs, no sector inference |
| 5-4-5 | P0 | Transferring position | limited | ledger.js | Affected positions and entry are explicit inputs, no sector inference |
| 5-4-6 | P0 | Receiving position | limited | ledger.js | Lacks real facility automation, display annotations and local delegation |
| 5-4-7 | P0 | Point outs | limited | ledger.js | No delegated airspace or automatic entry permission |
| 5-4-8 | P1 | Automated information transfer | limited | ledger.js | No live communications or inferred agreement |
| 5-4-9 | P1 | Prearranged coordination | limited | ledger.js | No live communications or inferred agreement |
| 5-4-10 | P1 | En route data block | limited | ledger.js | Lacks real facility automation, display annotations and local delegation |
