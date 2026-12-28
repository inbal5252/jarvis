# What the video editor knows

The editor (`showcase/tauri/sidecar/videoeditor.mjs`, `videoplan.mjs`, `videorender.mjs`) is not a trained model. It follows rules that were measured on edits that did far better than their creators' usual ones (27 December 2026: about fifty found, six looked at cut by cut), and it keeps his own taste as numbers, from what he changes and from edits he gives it ("learn from this edit").

## To the beat (`beatTimeline`)
- Shots of about 1.2 to 1.7 s before the drop, about half a second to one second after it. Every cut on a beat.
- A riser before the drop; on it a white flash (5 frames), a shake of 3 to 5 frames and split colours.
- Fast, slow, fast inside a shot. Now and then four quick pictures in two beats.
- Wide, middle and close take turns; the same clip never twice in a row; the last shot stays longer.

## Character edit (`styleTimeline`, `char`; `doom` is the same with green)
Studied: a 23 s fan edit (15.8 s to the drop) and the songs and titles of the others found.
- Before the drop about 2.4 s a shot, every shot comes closer (3% to 14%), slowed to 50 to 75%, pale colours.
- A line from the clips right before the drop, with the music down, then about a quarter second of black.
- The drop: flash, deep hit, sub drop, shake, split colours. After it about 0.9 s a shot, a small shake on every cut, fast then slow.
- After the drop: green shadows, crushed blacks, dark edges, soft glow, fine grain. No black bars.
- The title in thin wide capitals. The end burns out to white, so it loops.
- Usual music: slowed phonk or a choir. He brings the song.

## Commercial (`styleTimeline`, `ad`)
Studied: a phone advert with 32 million views.
- Opens on a detail, then detail, whole, use, detail, whole, and a card with the name for about 3 s.
- Hard cuts only. 1 s for details, 2 s for the product. Everything slowed by the same amount, a slow push in or out.
- Bright, even, natural colours. At most four words at a time, soft in and out. Quiet air and low sounds, no hits.

## Somebody talks (`talkTimeline`)
- Pauses, fillers and false starts go. The picture changes at least every 3 to 5 s: closer, wider, or another picture.
- Captions of one to three words at chest height, the word being said in colour.
- Clicks and pops 12 to 18 dB under the voice, a hit only on a key line, the music goes down under the voice.

Everything ends at -14 LUFS, the loudness the video sites play at.

## Motion graphics without clips

In Studio on the Mac, choose Motion graphics or try `Make a 9 second motion graphics video saying "Ready" then "Set" then "Go"`. Put exact titles in double quotes or separate them with “then”. The animation uses the words you give it. A request like “Make a vertical motion graphics video about ocean tides” asks the configured Gemini model for short titles. If it cannot write them, Jarvis animates the topic and tells you.

- Choose Orbit for blue and mint rings, Pulse for warm moving bars, or Minimal for type on cream.
- Choose wide, vertical or square and a duration from 4 to 45 seconds. Say “silent” to leave out the chimes.
- Use up to eight titles of 90 characters each. Short titles work best.
- The Mac renders a finished 30 fps MP4 in Roamies → Videos. Find it under Your edits. The CapCut switch applies to clip edits.
- Say “stop the animation” or use Stop to cancel.

The renderer in `motion.mjs` draws the shapes and text locally using the editor’s bundled fonts and FFmpeg. The title-only mode needs no AI key.

## 3D models

Say “Make a 3D model of Saturn” in Studio or the iPhone camera. On the Mac, Jarvis opens a new USDZ file in Roamies → Models. On the phone, choose Add 3D, tap a model, then drag, turn or resize it. Save 3D exports a static copy. The camera can animate parts such as the orbiting planets.

The ten choices in the phone picker work locally. Custom models use Gemini to assemble simple shapes. These are visual approximations. Measurements and fine details can be inaccurate.

Hands-free listens for another question after the spoken answer. It stops on silence, Stop or leaving the camera. Voice transcription and visual questions still use the Mac and Gemini. For a longer explanation after a quick answer, say “Tell me more.”
