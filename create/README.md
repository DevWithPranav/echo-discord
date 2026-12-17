# create-echo-discord

Creates a new Discord bot with [Echo Discord](https://github.com/DevWithPranav/echo-discord), the framework that handles the infrastructure so you can focus on your bot's features.

```bash
npm create echo-discord@latest my-bot
# or
npx create-echo-discord@latest my-bot
```

Then:

```bash
cd my-bot
npm run setup              # bot token and database
npm run start:dev          # run the bot; restarts when you save
npm run make:command hi    # your first command
```

Options (after `--` with `npm create`):

| Option | |
|---|---|
| `--yes` | Use the defaults, don't ask anything |
| `--no-install` | Don't install dependencies |
| `--no-git` | Don't initialize a git repository |

Requires Node.js 20.19 or newer. Everything else (commands, components, events, databases, translations, scheduled tasks, Docker) is documented in the README of your new project and [on GitHub](https://github.com/DevWithPranav/echo-discord#readme).
