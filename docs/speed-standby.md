# Faster checked actions and quiet standby

Clear, single-step app opens, literal button presses in a named installed app, and public web searches use the existing tools directly. This removes a model selection/response round trip. Ambiguous, combined, scheduled, destructive and private-phone requests retain the normal path. All existing tool approval and safety checks run. Stop aborts the request and suppresses late success, but cannot undo a click already sent to macOS.

`quicktasks.mjs` owns one abortable job. Queue ownership prevents overlapping prompts; Chat shows the actual pending request. Full tool details and source links remain in Chat, with a brief factual spoken result. Recent direct outcomes are supplied as data to Live so follow-up questions can refer to them without repeating the action. New conversation clears these hints.

Chat focus or the first typing event after an idle spell preconnects the existing selected Live session without sending a conversation turn. `pathperf.mjs` times tools using a monotonic clock and logs only path, elapsed time and whether execution returned without throwing. A returned error string is not proof of task success. Simultaneous front-window readers share only an in-flight helper process; completed observations are never cached and an action invalidates an outstanding read.

Standby fills the current monitor using temporary bounds without changing the saved panel size. The orb uses CSS transforms/opacity, no canvas or JavaScript animation timer. Hidden panel avatar drawing stops. The native loop skips desktop cursor/window queries while the orb covers the screen, preserving modifier-key and drawing input. Dashboard rendering and large state serialization are skipped while waiting. Camera/screen frame feeds stop; background results stay in Chat, with narration and proactive news held. Scheduled work is not disabled.

Clap detection retains its measured thresholds, including the 420 ms quiet-after check to reject noise. Wake-word listening uses the existing authorized native helper. Both use the same wake gate as the visible orb button. Unknown/locked Mac state refuses wake. Stop or closing standby during the check prevents a delayed wake. Speech events stay ordered during that check; an already-started utterance may finish even when the normal listening preference is off. No OS permissions change.

Wake displays on the next available paint. The short card animation does not gate conversation or tool execution. No automatic briefing replaces the conversation. Explicitly configured unlock briefing/music/workspace features remain available. Escape/Leave standby restores the panel; a new request dismisses the entrance immediately. Reduced-motion preferences are honored.

## Measurement

Installed-app timings, build/test results and resource samples are outside git under `~/Developer/jarvis-speed-standby-2026-12-29/`. Compare request receipt to tool result separately from complete response. Playback scheduling plus its existing lead estimates first audible sound; it is not a microphone measurement. Cold and warm sessions differ, and model/network responses vary. A single observed sample is not a universal latency guarantee. Never commit request contents, credentials or user data in diagnostics.
