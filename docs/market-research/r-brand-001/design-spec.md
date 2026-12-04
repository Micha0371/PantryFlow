# Provisional visual and motion specification

Discovery guidance, not production approval. Preferred hypothesis: B Warm Everyday.

## Palette and type

Retain brand green `#5B8C6A` for recognition and the existing logo. Use `#416B4E` for filled primary buttons with white labels; the lighter brand green must not be assumed to provide adequate white-text contrast. Text `#1F2A24`; supporting text `#465B4D`. B proposes warm background `#FCF8F0`, art surface `#F1E8D7`, honey `#C28A31` and terracotta `#C2846B`. Decorative accents convey no state or instruction. Existing Low/Out/In Stock meanings stay intact and are accompanied by text.

Retain system typography and current hierarchy; concepts use roughly 26/20/15 scale within mobile screens. No text inside illustrations. Keep CTA labels real and localizable. Targets at least 48 dp for the proposed native pilot, visible keyboard focus in browser review, wrapping labels and content-driven heights. Verify text contrast at least 4.5:1 for normal text and 3:1 for large text, plus applicable non-text contrast; measure actual combinations and states before implementation.

## Illustration system

Use rounded vector outlines, simple jars/shelves/baskets and flat, restrained color. Two or three small objects per vignette; consistent optical line weight around 3 units in a 240×170 concept viewbox. No texture bitmap or licensed external icon dependency. Default decorative art is hidden from assistive technology; the title, explanation and action carry all meaning.

Empty pantry: shelf and jars. Empty shopping: basket and note. Art budget about 150 dp tall, never above the main action in reading order. At large text or compact available height, shrink/hide decorative art first and allow vertical scroll; never hide an action or impose a fixed screen height. Do not place large illustrations among inventory rows.

C explores one human figure as a recurring visual motif, not a conversational agent. Before commissioning poses, evaluate perceived age/tone and representation, then decide whether varied people or object-only vignettes are more maintainable. No assumption of one household composition, gender role, diet or purchasing power.

## Copy and truthful states

| Touchpoint | English | German |
|---|---|---|
| New pantry | Your pantry starts here. Add a few things you regularly keep at home. | Hier beginnt dein Vorrat. Füge ein paar Dinge hinzu, die du regelmäßig zu Hause hast. |
| Empty shopping | Nothing to buy yet. Add something whenever you’re ready. | Noch nichts auf der Einkaufsliste. Füge etwas hinzu, wenn du möchtest. |
| Confirmed completion, proposed | Shopping trip finished. | Einkauf abgeschlossen. |
| Return, proposed | Welcome back. Want to check a few pantry items? | Willkommen zurück. Möchtest du ein paar Vorräte prüfen? |

These are draft localizations. A list being empty does not prove nothing needs buying; the shopping heading describes list state, not pantry sufficiency. Completion copy appears only after confirmed writes; clearing completed entries does not by itself prove every pantry item is updated. Return copy must not imply a verified inventory. No guilt, streaks, points, unsolicited advice or promised savings. Loading, failed reads and filtered no-results require their own truthful explanations; never substitute a cheerful first-use illustration.

## Motion proposal

One completion event only: basket settles by at most 4 dp over 180 ms, ease-out, once after confirmed success. No loop, bounce, confetti, parallax, sound, haptic requirement or delayed navigation. These are proposed bounds for a later pilot, not evaluated optimums. Status feedback and actions appear immediately and remain understandable without motion. The discovery gallery is static deliberately.

Native pilot: query `AccessibilityInfo.isReduceMotionEnabled()` before starting decorative motion, default to no motion while unknown or on query failure, subscribe to `reduceMotionChanged`, cancel active decorative animation when enabled, and remove listeners on cleanup. Reduced motion uses the same final static state and text. Browser prototype honors reduced-motion CSS but cannot validate the native behavior.

## Asset and pilot handoff

After concept approval, extract only selected original SVGs to named reusable assets with viewBox, color-role definitions, creator/date, source, rights status and approval reference. Keep an unmodified logo reference; never ship alternative logo drawings accidentally. Review rights/trademark disposition, originality and commercial use before release. No large library purchase or generation now.

Later pilot gate: native empty pantry and shopping states plus optional completion motion; verify EN/DE, Android font scale 1.0/2.0, small phone, TalkBack, reduced motion at launch and during animation, keyboard, offline/read failure, slow/unconfirmed writes, populated list density and navigation. Run existing relevant tests and Android journeys on the pilot commit. Record package/build and actual device results; do not infer passing accessibility from this study.
