# B-2A Spirit crew station — research notes for sim/f22/b2cockpit.js

Legend: **[C]** confirmed by a public source / public-domain photo, **[P]** visible in the reference photos but the
function is not documented (labelled from its appearance), **[I]** inferred (generic USAF practice, not documented
for the B-2). Nothing here comes from a flight manual: the B-2 -1 is not public.

## Sources
- Wikipedia, "Northrop B-2 Spirit": crew of two, pilot left / mission commander right, provision for a third seat;
  quadruplex fly-by-wire; AN/APQ-181 LPI radar, GPS-aided navigation; 13 MIL-STD-1750A computers on 26 1553B buses.
- Air International, Sept 2006 (aviadejavu.ru/Site/Arts/Art57468.htm): "Eight 6in liquid crystal multi-function
  displays dominate the cockpit instrument panel. All relevant information ... can be displayed to either pilot";
  "fighter-type control stick rather than the more usual 'spectacle' control column"; "Both crewmembers sit on ACES II
  zero-zero ejection seats".
- The Aviationist, 29 Apr 2019 (first in-flight cockpit video): "3x MFD in front of each pilot in the typical T-shape
  arrangement" + one below; top row EICAS (left), PFD/EADI (centre), FCS status (right); bottom HSD (triangle own-ship,
  threats, waypoints); "each seat has its own throttles, on the left hand side of the pilots (sticks are central)";
  radio data: COMM1/COMM2 UHF, HF, Have Quick WOD, Link 16 "ANT DPLOYD".
- National Interest / Warrior Maven interviews (Lt Col N. Polidor, 29th TSS): "We have eight displays ... weapons,
  communications, flight characteristics, atmospheric conditions, engines, electrical systems and hydraulics";
  data typed on the **DEP — Digital Entry Panel**.
- Goebel / vectorsite text (via 2009 copy): four 6 in colour MFDs per crew member, crew hatch in the belly, chemical
  toilet + cot carried on long sorties.
- Photos: user reference (_dbg/b2ref/user_ref_cockpit.png, wide-angle from behind the seats, pre-2010s panel);
  Wikimedia PD "Vice President Dick Cheney talking inside cockpit..." (r0.jpg / c2.jpg); exterior window shots
  (c0.jpg, w2.jpg). Note: r1.jpg in refs.json is an Airbus A330 MRTT flight deck, NOT a B-2 — not used.

## Layout per area
**Glareshield [C photo]**: no deep hood. A thin flat brow along the top of the panel, directly under the windscreen;
flat dark deck forward to the window sill. White floodlight strips under the brow over each crew's display group and
over the centre stack [P]; a row of 4 small amber lights at the centre top [P]; red lamps at the outboard ends [P]
(treated as master warning / caution repeaters [I]). The centre windscreen post rises from the middle of the brow;
two small boxes stand on the brow either side of it (r0) [P] (standby compass / light sensor [I]).

**Main panel [C]**: near-vertical, wide, three faces (pilot wing toed in, centre stack, commander wing). Each crew
member: 4 colour MFDs — 3 across the top (outboard EICAS, middle PFD/EADI, inboard FCS/systems), 1 centred below
(HSD, round compass-rose format). Photo colours: blue-over-brown attitude with yellow, green/white vector graphics,
blue/white engine bars. Around them: small lamp/switch blocks; outboard-lower a red-lit button block [P]; inboard-lower
a key matrix [P]. Centre stack: column of 3 round standby instruments (airspeed, attitude, altimeter) [P, I for
roles]; a white-legend annunciator matrix (caution/warning panel) [P]; below it an orange segment readout block [P]
(engine digital indications [I]; the 2019 video shows this replaced by an MFD [C]); right of it a narrow vertical
display with yellow bars [P]; under all of it a panel of knobs and lit toggles [P].

**Centre console [C photo]**: long pedestal between the seats. Forward-left: DEP keypad with a green text screen
(CDU-like) [C name / P look]; middle: a light-grey panel column of toggles [P]; right: the mission commander's four
black throttle levers in a quadrant (his left hand) [C]; aft: more knob/toggle panels, a yellow checklist binder lies
on it (r0) [C photo].

**Pilot's throttles [C]**: four levers on the left console (pilot's left hand); F118-GE-100 x4, no afterburner.

**Side consoles [I]**: comm (UHF/VHF/HF/SATCOM, Have Quick, Link 16 [C names]), lighting, fuel/CG management
(the B-2 trims CG with fuel), ECS / oxygen, defensive / EMCON, radar (APQ-181), engine start / APU. Outboard walls:
small vertical panels; right outboard has a green text display (radio/comm) [P].

**Sticks [C]**: fighter-type centre stick in front of each seat. Grip shape not documented [I: generic fighter grip
with trim hat, trigger, NWS/disconnect buttons].

**Rudder pedals [I]**: conventional pedals (yaw by split drag rudders through the FCS).

**Seats [C]**: ACES II zero-zero, side by side, ejecting through frangible roof hatches; yellow/black ejection handles
on both sides of the seat bucket (clearly visible in the user photo) [C photo].

**Overhead / walls [C photo r0]**: grey ceiling with a centre overhead strip; heavy window frames, four windows
(two windscreens + two side); crew entry hatch in the floor behind the seats with a ladder [C].

**Lighting [P]**: panel legends white/warm-white, annunciators white with red/amber captions, displays full colour on
black; no green NVIS wash visible in the photos. Night: dim warm floods + display glow.

## How the sim maps it
- Displays (sim/f22/b2mfd.js): EICAS (4x N2/EGT/FF/oil + alerts), PFD, FCS (B-2 planform: elevons, GLAS, drag rudders),
  HSD (bases, flak, airports, CCIP when bays open), FUEL (tanks + CG), WPN (2 bays x rotary launcher), HYD/ELEC,
  DEP and COMM green-text displays. Bezel keys select pages.
- Function: 2x four throttles (drag = all; Shift+drag = one engine, asymmetric thrust is real), stick + pedals follow
  the FCS inputs, gear handle, bay doors, master arm, weapon release (J), autopilot (ALT/HDG hold + autothrottle) on the
  centre stack, lights, BATT/APU/4 engine start switches, master caution/warning acknowledge, park brake.
