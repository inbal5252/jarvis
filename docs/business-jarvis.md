Jarvis business tools and reliability fixes

Type **Business help** in Mac Chat for the commands. **New tools** and **Local commands** show the other features. You can also use supported local commands by voice on the Mac. Use sample records first.

A simple business workflow

1. Type **Add deal Sample Brand**.
2. Type **Contact Sample Brand at person@example.com**, using the real recipient only when you intend to contact them.
3. Type **Quote Sample Brand $400 for one product demo, one revision, no paid usage**. This makes a proposal draft locally. It does not accept terms.
4. Use **Review my drafts**. **Send the draft to Sample Brand** displays the recipient, subject and body for approval. Changing a draft invalidates its pending approval.
5. Use **Mark deal Sample Brand negotiating**, **Follow up Sample Brand in 3 days** and **Deal task Sample Brand: prepare storyboard**.
6. Once you actually receive payment, type **Track earnings $400 from Sample Brand**. Use **Track refund $50 to Sample Brand** for a refund.
7. Ask **How much did I make this week?**, **How much did I make in the last 48 hours?**, **Business brief** or **Deal history Sample Brand**.

Amounts are manually recorded gross receipts minus recorded refunds. Quotes and invoices are excluded. Currencies remain separate. Fees and taxes are not deducted. A second identical entry within two minutes is suppressed to protect against a repeated request. A legitimate second payment of the same amount can be entered later.

More commands

- **My deals**, **Deal with Sample Brand**, **Deal history Sample Brand**
- **Set rate Reel $400**, **My rates**
- **Draft email to Sample Brand about a product demo**
- **Sync deal replies**, then **Draft reply to Sample Brand about a counteroffer for one demo**
- **Done deal task Sample Brand: prepare storyboard**
- **Money scout find brand partnership openings**
- **Money scout watch a brand name partnership openings**, **Money scout status**, **Stop money scout**
- **Call my phone with my business update**
- **Self heal**, **Open last report**
- **Stop**, **Stop local work**, **Stop all**

Email uses the existing connected Composio Gmail service. A provider message ID means Gmail accepted the message. It does not establish recipient delivery, agreement or payment. If the result is uncertain, Jarvis records delivery unknown and blocks automatic retry. Check Gmail Sent yourself before making another draft. Reply sync reads messages from saved deal contacts, preserves a source ID and never accepts an offer or sends a reply automatically.

Business phone updates require the existing configured phone line to be connected. This command does not enable another provider or a paid fallback. It asks before calling. Stop ends local work and the current owner phone route.

Business data stays in the app's local store. Draft writing uses the local model. Gmail receives approved sends and the account's reply queries. The ordinary briefing links to the locally kept business brief without adding the ledger to its model prompt. The requested phone update uses the existing call voice system.

What changed in reliability

- The exact nested-model and separate-node formats seen in the failed drawing logs now parse correctly.
- Recovery checks cannot label an all-failed action as done. Recovered drawings retain their original task title and show completion after recovery.
- A failed screen capture produces an explicit inability to see. The old view is not released as a new answer.
- The beginning of voice audio is retained while the input transcript arrives. Stopped replies reject late chunks.
- Switching a spoken list into a text card preserves playback. Chat keeps more of a long local reply.
- A text-only Live response has a local speech fallback. Mac recovery completions and local notifications use system speech so a second AI cannot reinterpret the result. That voice can sound different from the configured Live voice.
- Chat shows the active local task and Stop. The paired phone's Mac screen shows local work and a Stop local work control.
- Money Scout's search, watch and status commands reach the new handler. Factory accepts its documented name. Time Machine uses the existing tab reader. Self Heal receives redacted error categories from the shared runtime log.
- Stop cancels running local operations and clears Money Scout monitoring so the next scheduled check cannot restart it.

After rebuilding, verify these first

1. Ask a question after silence and listen for the first and last words. Compare the entire sentence with the displayed text.
2. Ask once for a water-cycle diagram. Expect one result, a visible working state and one completion. Asking what it made should not create it again.
3. Open different windows and ask what is visible. If capture fails, expect an explicit inability to see.
4. Start a draft or build. Verify the working label and Stop in Chat. Stop it and check that a cancelled result does not appear later.
5. Run the sample business workflow above. Check that the unpaid quote is excluded from earnings and a repeated payment is not counted twice.
6. Test Money Scout find, watch, status and stop. Expect sourced results or an honest no-results response.
7. Save and list a harmless Time Machine session. Open a generated website and its report from Chat.

External email delivery, the physical microphone/speaker and an answered phone call need a controlled real-device check. Automated tests use simulated delivery and isolated profiles. This build does not change macOS access settings. If the current screen or app-control permission is unavailable, Jarvis reports that limitation.
