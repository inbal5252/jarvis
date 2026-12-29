# Conversation and launch repairs

The current app is built from `roamies-src`. Codex works in `jarvis-codex` and merges locally after testing. The current launcher is `~/Developer/Jarvis.app`, distinct from the older `/Applications/Jarvis.app`.

The launcher used to exit whenever a process was already running. Reopening on Mac only summoned the avatar, and an explicit request could leave a compact window behind another app. `showcase/tauri/launch-current.sh` always passes `--panel` to the current build. The Rust shell handles macOS Reopen events, opens the panel on initial and repeated explicit launches and raises an existing compact panel. Quiet background starts retain their behavior.

Spoken opening lines are retained in the displayed answer. Native Live text carries its speech identity, and the notch reveals transcript words against received audio duration and the playback clock. Full text remains in Chat and Copy. This is phrase pacing, estimated from transcript chunks and audio lengths. The provider does not supply exact word timestamps here.

Mac playback has a 300 ms preroll with adaptive jitter handling. Chunks already scheduled play to their end. Explicit Stop still cancels quickly and rejects late chunks. Background speech and necessary local fallback utterances queue behind active audio. Finisher results normally use the selected Live voice, with local speech reserved for failure to obtain it.

`conversation.mjs` supplies grounded conversation guidance and commentary driven by actual running steps. After about 6.5 seconds without output, slow model tools can obtain a short generated update, with subsequent updates spaced about 14 seconds apart. A completed tool cancels unpublished commentary. The commentary model has no tools and receives only activity categories, elapsed time and limited step-return state. It receives no screenshots, document contents or credentials. Suspect completion/ETA language and repeated updates are dropped before their audio is published.

Builder, goal work, 3D/video rendering and background jobs use the same commentary mechanism through their actual work records. Updates remain secondary to user speech, approvals and foreground turns. Offline Brain does not use cloud commentary. This uses the existing selected Gemini Live service and voice, with no new provider, account or billing configuration. It consumes that service's normal allowance while enabled. No paid service is enabled as a fallback.

Hands-free replies now forward transcript text to the regular caption UI. Chat respects the existing Voice/Text preference. Local artifact-ready announcements use the selected voice when available. Task commentary does not mark ongoing work Done.

Generic opening language-model disclaimers are held before their audio is published and get one bounded correction asking for a specific, honest answer. This does not suppress a specific safety refusal or invent access. A model can still produce a poor answer, so the existing fresh-screen, approval and result-verification checks remain in place. No implementation can guarantee that all model-generated statements are correct.

Playback logs contain opaque speech IDs and scheduled, drained, stopped, underrun or unavailable events. Timings and played durations help distinguish provider delivery from speaker playback without logging audio or transcript content in those diagnostic events.

Automated coverage includes split disclaimer packets, delayed words/audio, repeated launch, queue draining, late audio after Stop, Mac/Linux jitter, caption preservation, cancelled commentary, approval waits and commentary outcome guards. Real microphone, Bluetooth and subjective voice-quality checks still require listening on the user's output device.

After rebuilding, open the existing Developer/Jarvis.app twice. The Jarvis panel should come forward both times. Open Chat and ask a short question, then a long explanation and a diagram. Confirm the full text matches what was spoken and remains after speech. Start a longer build and check that its update describes actual work. Interrupt with Stop and then ask another question. Old speech must not resume.

The 29 December checks passed all 336 sidecar test files and 28 native-shell tests. A bundled startup in an isolated profile with networking disabled accepted a local chat command without a runtime exception. Final targeted playback and Live checks also passed. The installed app accepted Local commands in Chat and a Check connections request. Its fresh check reported 32 working, zero failures and two optional features unset. Reading out that result used the existing Live voice: playback logged a 300 ms preroll and drained all 5.76 seconds without an underrun or interruption. This confirms delivery through the audio player, rather than subjective listening on the user's speakers. No real email, call or purchase was sent.

The installed-app check also exposed a name collision: Connect's Check again action was consumed by the quiet-check helper. Offered Connect checks now route to the connection checker before helper delegation, with a regression test for that path and the existing offered-action restriction.

The real startup check also established that this debug build's working Mac permissions belong to its existing Terminal launch route. A cold launch through Developer/Jarvis.app therefore opens the existing jarvis-run.command. Reopening while it runs sends --panel directly. This preserves the existing grants without changing macOS access settings. Terminal remains the host of the debug app.
