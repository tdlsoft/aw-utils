# Ticketing Engine

Domain-agnostic ticketing library: templates, hierarchical tickets, dependencies, approvals, activity and reporting. Built on Sequelize and PostgreSQL.

## Installation

The package is published to GitHub Packages as `@tdlsoft/ticketing-engine`.

**1. Log in to GitHub Packages (once per machine).** Enter your GitHub username, and a GitHub token with `read:packages` as the password:

```bash
npm login --scope=@tdlsoft --registry=https://npm.pkg.github.com --auth-type=legacy
```

**2. Add an `.npmrc` file** next to your project's `package.json`, and commit it:

```ini
@tdlsoft:registry=https://npm.pkg.github.com
```

**3. Install.** If your `package.json` already lists `@aw-utils/ticketing-engine`, run `npm install`. To add it to a project for the first time:

```bash
npm install @aw-utils/ticketing-engine@npm:@tdlsoft/ticketing-engine sequelize sequelize-typescript
```

`sequelize` and `sequelize-typescript` are peer dependencies, so the library and your application share one copy.

## Usage

Initialize once at startup with your application's Sequelize instance:

```ts
import { initTicketing } from '@aw-utils/ticketing-engine';

await initTicketing({ sequelize, schema: 'ticketing', runMigrations: true });
```

Your application owns the connection and closes it on shutdown.

## Releasing a new version

Raise `version` in `package.json` and merge to `main`. The `Publish GitHub Packages` workflow builds, tests and publishes it. A version that is already published is skipped.
