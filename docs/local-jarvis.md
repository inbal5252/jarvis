# Using Jarvis on this Mac

Open Chat and type **Local commands**. Try one of these messages at a time.
Use the wording at the start of each example to select a local command. Ordinary conversation, dictation and other parts of Jarvis still use your existing settings.

## Give Jarvis a goal

- **Goal mode for 2 hours, draft a launch plan for my bakery**
- **Goal status**, **Pause goal mode**, **Resume goal mode**, **Stop goal mode**
- **Open my goal report**

Leave the Mac awake and Jarvis running. The limit is 1 minute to 8 hours. Jarvis saves progress, drafts sections, checks for missing work and can finish early. If it gets stuck, look for a partial report or a paused goal. Reports are in the Goal reports folder under Roamies in your home folder. It can make drafts and local previews. It cannot do live research, make purchases or send work to others in this mode.

## Get step-by-step help

1. On the Mac, open the window you need help with and type **Live guide, create a folder in Finder** in Jarvis Chat. On your paired iPhone, open Camera, choose **Live Guide** and give the task.
2. Follow the step yourself. Use **Check it** on the Mac or **Check** on the phone to look for a visible clue. A visible label alone does not prove a step worked.
3. Use **Next** or **Back** to move. Use **Stop guide** on the Mac or the stop control on the phone.

Use a non-private view. Screen and camera features need existing access. Local guidance uses Apple Vision and Apple Intelligence on the Mac.

## Make and open something

| Type this in Chat | What to expect |
| --- | --- |
| Build a website for a bakery | A private one-page website |
| Make a presentation about garden herbs | An HTML slide deck with arrow keys and a print option |
| Build an app to track expenses | A small interactive app in Studio → Apps. Try lists and flashcards too |
| Make a 3D model of Saturn | A USDZ model. Custom objects use simple shapes |
| Make a 6 second motion graphics video saying Look then Listen | An MP4 with animated captions |

Use **Open** in the reply. **Show my builds** lists earlier Builder projects with an individual command for each. Try **Open my last build**, **Open my last model** or **Open my last video**. Check the text and numbers before using a draft.

## Teach and automate

- **Teach once** starts a demonstration. Show the steps, type **Finish teaching**, review in Recall, then type **Save it as my task** or **Cancel teaching**. Use **List taught tasks**. Never demonstrate passwords or private information.
- **Teach once Spark: tell me time for a break** saves a typed shortcut. Type **Spark** to run it.
- **One-word routine Orbit: tell me check the title, then tell me check the ending** saves multiple steps. Type **Orbit**. Use **Show my one-word routines** to see them.
- **Watch and act, when I open Calculator, tell me to check totals** watches once for up to 15 minutes. Also try **Watch and act, when Ready appears, start a 5 minute timer**. Use **Watch status** or **Stop watch**. Stick to reminders, timers, supported built-in apps and opening local results.

## Get another perspective

- **Second opinion on using paper notes instead of a screen** asks Apple Intelligence and the local Qwen model in Ollama independently. If one is unavailable its reply will say so.
- **Money Scout, music $10 monthly, gym $20 monthly** adds up costs you enter. Unlabeled amounts count as monthly. **Money Scout, income ideas for a photographer** asks for suggestions. It does not read your accounts, confirm live prices or move money.
- **Background read https://example.com** asks Jarvis to fetch a public HTTPS page without signing in. The site receives a normal web request. Use a public address with no personal details, tokens or search parameters. Blood Browser extracts a short excerpt in a temporary sandbox with no network or profile access. It cannot operate signed-in tabs.

The Mac build uses the local Apple Silicon Blood Browser 0.1.12 binary when its checksum matches the one in bundle.sh. The binary and the Ollama model qwen2.5:1.5b stay outside the source repository.
