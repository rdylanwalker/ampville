# Overnight playtest notes (2026-12-09)

Three play-throughs in a real browser (novice, intermediate, expert personas) plus my own
sessions. "Shipped" items are already pushed; "For your review" items are ideas I was not
sure counted as improvements, so I left them for you to decide.

## Shipped

- **Crowded layouts** (your example):
  - A 3× magnifier appears beside the cursor with the Wire/Meter tool when terminals crowd it.
  - Part labels no longer pile on top of each other. When two collide, the less important
    one shortens to its tag or hides; the selected or hovered part's label always shows.
  - Arrow keys nudge a selected planned part (Shift = 1 ft).
  - Tooltips sit above the part so they don't cover the neighbouring leads, and name the
    part's tag (F2, BAT1 ...). Wire tooltips name both ends.

- **Expert playthrough fixes** (each with a regression test):
  - Motor starting surges no longer depend on game speed. A correctly sized fuse used to
    blow at 4× speed but not at 1×.
  - A bonding jumper drawn as a wire was counted as "13 bonds", so the Ch3 objective could
    never complete.
  - New inspector rules:
    - wires leaving an inverter, generator or panels must carry the source's full output
      (an 18 AWG inverter feeder used to pass, then burn);
    - the battery disconnect must actually isolate the inverter;
    - a hot wire may not land on a neutral or ground terminal;
    - a generator's neutral must be connected.
  - Ch4 hint asked for 225–250 A protection that didn't exist. Class-T and DC breakers now go
    to 250 A, and the disconnect has a 100/250 A size choice.
  - Exploits closed:
    - Service calls are now limited per day (unlimited free apprentices printed money).
    - Inspection reputation counts once per day.
  - House status says "both legs on the same phase" or "over-voltage on one leg" instead of
    "POWER OUT".
  - Over-charged lead-acid levels off near 15.9 V instead of climbing to 18 V+, and wears
    faster while gassing.
  - Wire picker shows the largest fuse each size may have ("14 AWG · fuse ≤ 15 A"), not the
    ampacity that led players into a violation.
  - Hint and lesson text fixes:
    - Ch3 inverter AC wire size;
    - Ch4 PV wire size and the cold-voltage factor;
    - the grounding lesson on inverters;
    - lockout wording.

## Review decisions (2026-12-10)

The seven open questions from the expert (electrician/engineer) playthrough, each with what was
decided.

1. **Fuse overload curve is fast.** *Kept as is.* The curve is realistic for blade fuses
   (ISO 8820: 0.15–5 s at 2×) and fast for Class-T, but quick trips teach the lesson. This is a
   deliberate simplification.
2. **Over-panelled MPPT.** *Fixed.* The tracker now curtails the panels while the output is at
   its current limit in bulk, not only in absorb mode. A 30 A controller with 800 W of panels on
   12 V now draws about 404 W from PV for 388 W out, instead of 770 W in and 380 W "lost". It
   needed no solver change.
3. **Two 120 V inverters on L1/L2 destroyed as "hots tied".** *Fixed.* The hot-tie and DC-on-AC
   checks now join terminals only through elements of 2 Ω or less (wires, switches, breakers,
   fuses), never through a 240 V load. The house then reports both legs on the same phase.
   The Engineer's review uses the same check.
4. **"PV before battery" destroyed an MPPT on a coin flip.** *Replaced.* There's no random damage
   now. An auto 12/24 V MPPT woken by more than 30 V of PV latches 24 V and refuses a 12 V
   battery until both PV and battery are disconnected. Fixed-voltage controllers get the lesson
   popup.
5. **Code-rule strictness.**
   - A switch in a DC negative is cited (404.2(B)) only when that negative is grounded. In a
     floating system it is advisor feedback with no fine.
   - The 240.21(B) tap rule is *not* recognised. The wire-sizing concept now says so.
   - The GEC stays at 6 AWG, now cited as 250.64(B): 8 AWG only in conduit or armour, and the
     game's runs are exposed.
   - Ampacity stays on the 75 °C column, assuming 75 °C terminals. The wire-sizing concept says
     so and cites 110.14(C).
6. **Rules added:**
   - **110.9 interrupting rating** (chapter 3+). The first fuse or breaker off a battery bank
     must interrupt the bank's fault current (Σ V ÷ R_int per string). Ratings: blade fuse
     1 kA, DC breaker 10 kA, Class-T 20 kA. The Ch3 objective now says to protect the
     controller feed with a DC breaker.
   - **690.72**: PV wired straight to a battery.
   - **480.4**: batteries of different voltage classes joined + to +.
   - **230.67**: a house service needs a grounded SPD somewhere on its system (simplified: one
     SPD for the whole system, not one per house).
   - Still not modelled: GFCI/AFCI and the 690.13 PV disconnect.
7. **A neutral landed on the G bar.** *Fixed.* A load's or house's neutral on any ground terminal
   is cited (250.24(A)(5) / 250.142(B)) and no longer counted as a bond. N-to-G wires at sources
   and panels are still bonding jumpers.
