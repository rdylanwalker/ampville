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

## For your review

### From the expert (electrician/engineer) playthrough

These are physics or code-rule questions I left alone, because each is a judgment call or a
larger change:

1. **Fuse overload curve is fast.** A fuse at 1.28× its rating opens in about 23 s, and at
   1.5× in about 10 s. Real UL 248 fuses carry 135 % for minutes. Faster trips teach the
   lesson quickly, so this may be a deliberate game choice. Your call.
2. **Over-panelled MPPT.** A 30 A controller with 800 W of panels on a 12 V battery reads
   512 W in and about 390 W out, and books the difference as "loss". A real controller
   curtails the panels instead. The fix belongs in the controller's solver stamp (input
   power = output ÷ efficiency once the current is clamped). I tried a tracker-only fix; it
   was not enough and I reverted it. The change touches solver convergence, which was hard
   to get stable, so it needs a careful pass.
3. **Two separate 120 V inverters sharing a neutral, feeding L1 and L2, are destroyed as
   "hots tied together".** The connectivity check passes through the house's 240 V load. Real
   unsynchronised inverters give a wandering L1–L2 voltage, not a dead short. It's an edge
   case; the fix is to join hots only through low-impedance parts.
4. **"PV before battery" destroys an MPPT 50 % of the time** even at 46 V, well under its
   100 V limit. The real risk is wrong 12/24 V auto-detection. A PWM controller fed 46 V
   (over its 30 V limit) is never destroyed, because the battery clamps it.
5. **Code-rule strictness.**
   - A switch in a DC negative is flagged under NEC 404.2(B), which is written for AC
     premises wiring.
   - The 240.21(B)(1) 10-ft tap rule isn't recognised.
   - The 6 AWG GEC minimum is stricter than 250.66(A), which allows 8 AWG.
   - 110.14(C) would put circuits ≤ 100 A on the 60 °C ampacity column (8 AWG = 40 A).
   - All of these are deliberate simplifications or honest gaps; it's your call how strict
     the game should be.
6. **Not modelled (ideas):**
   - interrupting rating of blade fuses / DC breakers against bank fault current (110.9)
   - GFCI/AFCI
   - PV disconnect (690.13)
   - an SPD requirement (the SPD description cites 230.67, but nothing checks it)
   - a rule against paralleling batteries of different voltages (the BMS just trips every
     2 minutes)
   - a rule requiring a charge controller between panels and battery (690.72)
7. **A neutral landed on the G bar** escapes neutral-size checks. It now usually shows up as
   an extra bond, if the panel is also bonded.
8. **Small numeric mismatches:**
   - Genset description says ~0.5 gal/h at half load; the model burns 0.36.
   - The Ch3 night hint says "≈ 2 kWh"; the model uses about 2.5.

