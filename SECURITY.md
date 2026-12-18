# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| Latest release (`production`) | Yes |
| `LTS` branch | Yes, for security fixes |
| Older releases | No. Please upgrade. |

## Reporting a vulnerability

**Do not open a public issue for a security problem.**

Report it privately through GitHub: open the repository's [Security tab](https://github.com/DevWithPranav/echo-discord/security) and choose **Report a vulnerability**. Include:

- What the problem is and what an attacker could do with it
- The affected version, file or setting
- Steps to reproduce it, or a proof of concept

Remove real bot tokens, database credentials and other secrets from anything you send.

You can expect an acknowledgement within a few days. Once the problem is confirmed, a fix is prepared privately, released, and then disclosed in a security advisory that credits you, unless you prefer not to be named.

## Leaked bot tokens

If your own bot's token has leaked (in a commit, a log or a screenshot), that is not a vulnerability in Echo Discord: reset it right away on your application's **Bot** page in the [Discord Developer Portal](https://discord.com/developers/applications) and update `BOT_TOKEN` in `.env`.
