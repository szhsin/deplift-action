# Shared Workflows

Reusable workflows for my GitHub repos. `deplift.yml` updates the dependencies with [deplift](https://github.com/szhsin/deplift), then reviews and merges the update.

## Jobs

1. **update**: updates the dependencies, runs the tests, builds the library and website, and checks that a clean install works, including in `example` or `examples`
2. **open-pr**: opens a PR, as a draft if any of that failed
3. **review**: Claude follows [`review/instructions.md`](review/instructions.md) and comments on the PR with its review, or with a suggested fix if anything failed
4. **merge**: squash-merges the PR
5. **deploy**: runs CI on the merged code, then deploys the website

The PR is merged only if everything passed and Claude approved it. Otherwise it stays open, and the next run updates and reviews it again. To stop a PR from being merged, convert it to a draft.

Before the merge, only **update** runs the new packages. It has no secrets and can't write to the repo. It can still write to the repo's Actions cache, so workflows that deploy or publish shouldn't restore a cache.

## Usage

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
- a `gh-pages.yml` workflow with a `workflow_dispatch` trigger, if it has a website

The website is expected in `./website`. If it's somewhere else, set `website-path`, such as `.` when the whole repo is the website:

```yaml
    uses: szhsin/shared-workflows/.github/workflows/deplift.yml@v2
    with:
      website-path: .
```

## v1

`szhsin/shared-workflows@v1` is an action that only updates the dependencies and opens a PR.
