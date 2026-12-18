# Contributing to Echo Discord

Thanks for helping improve Echo Discord. This guide covers how to set up the repository, what a good change looks like, and how it gets from your branch to a release.

Echo Discord is a framework for building Discord bots, not a bot. Every change is judged by what it does for the developers who build on it: less boilerplate, clearer errors, safe defaults. A change should work for any bot, with no project-specific IDs, links, branding or credentials.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to contribute

- **Report a bug** with the [bug report form](https://github.com/DevWithPranav/echo-discord/issues/new?template=bug_report.yml).
- **Suggest a feature** with the [feature request form](https://github.com/DevWithPranav/echo-discord/issues/new?template=feature_request.yml).
- **Improve the docs.** Typos, unclear steps and missing examples in the README are worth a pull request on their own.
- **Fix an issue.** Issues labelled [`good first issue`](https://github.com/DevWithPranav/echo-discord/labels/good%20first%20issue) are a good start; [`help wanted`](https://github.com/DevWithPranav/echo-discord/labels/help%20wanted) marks the ones the maintainer would especially like help with.

Security problems are the exception: never report them in a public issue. See [SECURITY.md](SECURITY.md).

For anything larger than a small fix, open an issue first so the approach can be agreed before you put time into it.

## Setting up

You need [Node.js](https://nodejs.org) 20.19.0 or later and Git.

```bash
# Fork the repository on GitHub first, then:
git clone https://github.com/<your-username>/echo-discord.git
cd echo-discord
git remote add upstream https://github.com/DevWithPranav/echo-discord.git
npm install
```

To run the bot while you work, use a test application and a test server, never a bot that real users depend on:

```bash
npm run setup       # writes .env and config/database.yml
npm run start:dev   # restarts on every save
```

## Running the tests

```bash
npm test
```

The tests use Node's built-in test runner. Database tests run for every driver that is installed and reachable, and skip the others with a message saying why. Cloudflare D1 uses a mock and always runs.

To test against every database, as CI does, install the drivers without saving them to `package.json` and point the tests at running databases:

```bash
npm install --no-save better-sqlite3 mongoose mysql2 pg

export TEST_MONGO_URI=mongodb://127.0.0.1:27017
export TEST_MYSQL_URL=mysql://root:test@127.0.0.1:3306/echo_test
export TEST_POSTGRES_URL=postgres://postgres:test@127.0.0.1:5432/echo_test
export TEST_REQUIRE_ALL=1   # fail instead of skipping when a database is missing
npm test
```

The **Database tests** job in [.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml) shows the container images CI uses.

## Making a change

1. **Branch from `dev`.** Name the branch after the kind of change:

   ```bash
   git fetch upstream
   git checkout -b feat/my-feature upstream/dev
   ```

   | Prefix | Use for |
   |---|---|
   | `feat/` | A new feature |
   | `fix/` | A bug fix |
   | `patch/` | A small correction |
   | `docs/` | Documentation only |
   | `chore/` | Tooling, CI and dependencies |

2. **Make the change.** Keep it focused on one thing; unrelated fixes go in their own pull request.
3. **Test it.** Run `npm test`, and add or update tests for what you changed.
4. **Update the docs.** If users would notice the change (a new setting, command, generator or behaviour), update the README in the same pull request. New settings also belong in `config/bot.yml` with their default and an explanation.
5. **Commit** with a message in the [Conventional Commits](https://www.conventionalcommits.org) style, for example `feat: add a cooldown bypass for owners` or `fix(d1): retry on rate limits`.
6. **Open a pull request into `dev`** and fill in the template.

### Code style

There is no formatter or linter to run; match the code around you:

- ES modules (`import` / `export`), `async` / `await`, and double quotes.
- Comment *why*, not *what*. Exported functions get a short JSDoc comment.
- Errors that a bot developer can cause (a bad setting, an invalid command file) should say what is wrong and how to fix it, and name the file or setting.
- Prefer configuration in `config/bot.yml` over values hard-coded in `src/`.
- Don't add a dependency when a few lines of code will do. Database drivers are never dependencies of the framework: `npm run setup` installs the one a bot uses.

### What CI checks

Every pull request runs:

- **PR policy**: the branch is allowed to merge into its target (see [Branches](#branches)).
- **Check**: a syntax check of every file, an audit of production dependencies, and a lint of the GitHub workflows.
- **Database tests**: the full test suite against D1, SQLite, MongoDB, MySQL and PostgreSQL.
- **Docker image**: the image builds.

All checks must pass before a pull request can be merged.

## Branches

| Branch | Purpose |
|---|---|
| `dev` | Default branch. All new work is merged here. |
| `dev-server` | Running on the development server. |
| `staging` | Release candidate, tested before production. |
| `production` | Live version. |
| `release-vX.Y.Z` | Created automatically for each version published to npm. Read-only. |
| `LTS` | Long-term support fixes. |

No one pushes to these branches directly; every change arrives through a pull request.

### LTS fixes

Open a pull request into `LTS` and add the `LTS` label. A pull request into `LTS` without the label, or with the label but another target, fails the **PR policy** check.

## Releases (maintainers)

Code moves forward one step at a time, each through a pull request: `dev` → `dev-server` → `staging` → `production`. Use a merge commit, not squash, so the branches keep the same history. Each merge deploys to that environment.

Before promoting to `production`, bump `version` in `package.json` following [Semantic Versioning](https://semver.org). After the production deploy, CI publishes `create-echo-discord` to npm, creates the `release-vX.Y.Z` branch and publishes the GitHub Release.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
