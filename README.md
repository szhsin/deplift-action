# Shared Workflows

Reusable workflows for my GitHub repos:

- [Dependency update](#dependency-update)
- [GitHub Pages deploy](#github-pages-deploy)

## Dependency update

`deplift.yml` updates the dependencies with [deplift](https://github.com/szhsin/deplift), then reviews and merges the update.

### Jobs

1. **update**: updates the dependencies, runs the tests, builds the library and website, and checks that a clean install works, including in `example` or `examples`
2. **open-pr**: opens a PR, as a draft if any of that failed
3. **review**: Claude follows [`review/instructions.md`](review/instructions.md) and comments on the PR with its review, or with a suggested fix if anything failed
4. **merge**: squash-merges the PR
5. **deploy**: runs CI on the merged code, then deploys the website

The PR is merged only if everything passed and Claude approved it. Otherwise it stays open, and the next run updates and reviews it again. To stop a PR from being merged, convert it to a draft.

Before the merge, only **update** runs the new packages. It has no secrets and can't write to the repo. It can still write to the repo's Actions cache, so workflows that deploy or publish shouldn't restore a cache.

### Usage

```yaml
name: Dependency update (deplift)

on:
  schedule:
    - cron: "5 0 * * 6" # every Saturday at 00:05 UTC
  workflow_dispatch:

jobs:
  deplift:
    uses: szhsin/shared-workflows/.github/workflows/deplift.yml@v2
    permissions:
      contents: write
      pull-requests: write
      actions: write
    secrets:
      ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
      CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}
```

The repo needs:

- one of these secrets, to pay for the review (the API key is used if both are set):
  - `ANTHROPIC_API_KEY`: a key from the [Claude Console](https://platform.claude.com), which uses API credits
  - `CLAUDE_CODE_OAUTH_TOKEN`: created with `claude setup-token`, which uses the Claude plan's own usage
- `workflow_dispatch` as a trigger in `ci.yml`
- a `gh-pages.yml` workflow with a `workflow_dispatch` trigger, if it has a website (see [GitHub Pages deploy](#github-pages-deploy))

The website is expected in `./website`. If it's somewhere else, set `website-path`, such as `.` when the whole repo is the website:

```yaml
uses: szhsin/shared-workflows/.github/workflows/deplift.yml@v2
with:
  website-path: .
```

### v1

`szhsin/shared-workflows@v1` is an action that only updates the dependencies and opens a PR.

## GitHub Pages deploy

`gh-pages.yml` builds a repo's website and deploys it to GitHub Pages. After CI, it only runs if CI passed, and it deploys the commit that CI tested.

Before deploying, it opens every page of the built site in Chrome. If a page has JavaScript errors or is missing files, the run fails and the live site stays as it is.

Only the **build** job runs the website's packages, and it can't write to the repo or to Pages.

### Usage

```yaml
name: Deploy to GitHub Pages

on:
  workflow_dispatch:
  workflow_run:
    workflows: ["CI"]
    types: [completed]
    branches: [master]

jobs:
  gh-pages:
    uses: szhsin/shared-workflows/.github/workflows/gh-pages.yml@v2
    permissions:
      contents: read
      pages: write
      id-token: write
    with:
      output-path: build
```

| Input          | Default     | Description                                                           |
| -------------- | ----------- | --------------------------------------------------------------------- |
| `output-path`  | required    | Folder the build writes the site to, inside `website-path`            |
| `website-path` | `./website` | Folder of the website, such as `.` when the whole repo is the website |

The repo needs:

- "GitHub Actions" as the source in Settings → Pages
- no `concurrency` block of its own in `gh-pages.yml`: this workflow already runs one deploy at a time, and GitHub cancels the run as a deadlock if both use the same group
- the site's base path, such as `/react-accordion/`, set in the website's own config. It must be the repo's name, because the check opens the site there.
- an `npm run build` script in the website that does everything else the site needs, such as setting a version number
