# Deskhand

Talk to your Windows PC, and Claude works the mouse and keyboard for you.

![Deskhand after finishing a task](docs/bar.png)

Press **Ctrl+Alt+Space**, then talk or type: "open my downloads", "find the cheapest one on this page", "where do I change the mic?". Claude looks at the screen, acts, checks the result and tells you what happened.

It is an independent project, inspired by the idea behind OpenAI's Skydive. It shares no code, design or branding with it and isn't affiliated with OpenAI or Anthropic.

## Set up

You need Windows 10 or 11, [Node.js](https://nodejs.org) 20+, and [Claude Code](https://claude.com/claude-code) installed and signed in. Deskhand uses that login, so there is no separate API key, and requests count toward your plan.

```
git clone https://github.com/PSR22fr/deskhand
cd deskhand
npm install
npm start
```

For voice, set `GROQ_API_KEY` to a key from [Groq](https://console.groq.com/keys). Typing works without it. Replies use the voices built into Windows.

## Live mode

![Live mode](docs/live.png)

Press **Live** for a real back-and-forth conversation. Your voice streams the whole time, the screen is sent about once a second, and you can interrupt or change the task while it works. Claude can't take live audio and video, so this mode runs on Google's Gemini Live (`gemini-4-live`) instead.

Set `GEMINI_API_KEY` to a key from [Google AI Studio](https://aistudio.google.com/api-keys). There is a free tier, and **Google says it uses free-tier content to improve its products**. With a paid key, Live mode costs money for as long as it's on. It ends when you press Live again, hide the bar, or stay quiet for 5 minutes.

Use headphones if it reacts to its own voice or to a video that's playing.

## Let Claude Code control the PC

```
claude mcp add --scope user deskhand -- node C:\path\to\deskhand\src\mcp.js
```

New Claude Code sessions then get these tools: `look`, `elements`, `click`, `type`, `key`, `scroll`, `drag`, `open`, `windows`, `focus`, `point`, `wait`. Deskhand starts by itself if it is closed. The bar shows when Claude Code is in control, and the same rules below apply.

## Staying in charge

![Deskhand asking before a delete](docs/approval.png)

- **Stop:** press Esc, press Stop, or say "stop".
- **Take over:** move the mouse and the next action is cancelled.
- **It asks first** before clicking buttons like Send, Buy, Delete or Install, pressing Enter in chat and mail apps, and typing in a terminal. You can make it ask before every action.
- **It won't type into password fields** it can recognise.

The app enforces these checks, not the prompt. They work from button names and window titles, so an unlabelled icon or a button in another language can get through. Text on a web page could also try to trick the model. Watch it work, and close private windows first.

## What leaves your PC

- Screenshots of your main screen and your requests go to Anthropic while Claude is working.
- With the mic on, clips of speech go to Groq to become text.
- In Live mode, your mic and main screen stream to Google the whole time it's on, except while an approval question is showing.
- The control server listens only on this PC and needs a random token that changes at every start.

## Limits

- Claude sees a new screenshot after each action, and Live mode sees about one frame a second, so neither can react to fast-moving things.
- Main screen only. It can't control windows running as administrator.

## Tests

`npm test` checks the approval rules. `npm run test:live` moves your real mouse in a small test window and sends Claude one request. `npm run test:gemini` does the same for Live mode with recorded speech (see the top of `test/live-mode.js`).

MIT license.
