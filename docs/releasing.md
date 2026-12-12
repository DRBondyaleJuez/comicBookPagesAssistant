# Versions and releases

The app is used locally, so a release is a version number, a changelog entry and a git tag. Nothing is published.

## Make a version

On `main`, with everything merged and the checks passing:

```sh
npm run release
```

It works out the next version from the commits since the last tag, writes it into `package.json`, `package-lock.json` and the MCP server's `package.json`, adds the changes to `CHANGELOG.md`, commits and tags. Nothing leaves your computer until you push with `git push --follow-tags`.

To see what it would do, run `npm run release -- --dry-run`. To choose the version, such as for the first release, run `npm run release -- --release-as 1.0.0`.

## How versions are numbered

The changelog comes from the commit messages, which follow [Conventional Commits](https://www.conventionalcommits.org): `feat:` raises the middle number, `fix:` and `perf:` the last one, and `BREAKING CHANGE:` in the message the first one. `feat`, `fix`, `perf` and `docs` are listed; the rest are not.

The app takes its version from `package.json`. It shows it under **Help → About** and writes it into the `.cbpm` files it saves. The version of the document format is a separate number (`schemaVersion`), raised by migrations.

## The MCP server on its own

`npm run pack:mcp` makes `comic-panels-mcp-<version>.tgz`, which `npx` can run without the rest of the project, on this computer or another.

## If it is ever put on a website

`npm run build` makes a static site in `dist`. Set `BASE_PATH`, such as `/comics/`, to build it for a folder of a site. `npm run e2e:dist` builds it that way and checks that it loads, installs and works offline. To connect an AI agent to it, start the MCP server with `--origin` and the site's address.
