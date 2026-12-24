# Cedar

Medical-center system. npm-workspaces monorepo: apps/web, apps/api, apps/staff,
apps/staff-api, shared.

## Agreed decisions
- Agreed decisions live in one file: DECISIONS.md. If it does not exist, or the
  shared log and account-sync notes are still separate, propose merging them.
- You may read the whole project. Before changing anything already agreed,
  check DECISIONS.md, tell me what would change and why, and wait.

## Approvals
- Ask before editing files, committing, pushing, deploying, deleting,
  installing or sending anything.
- Propose a short plan first.

## Proof
- Run the checks yourself. Report passed, failed and skipped.
- Never say something works unless you tested it. Say where it was tested.
- Report separately: implemented, tested, manually accepted, deployed.

## Portability
- Do not assume a fresh GitHub clone runs on another computer or OS.
- When adding setup steps or dependencies, flag anything tied to Windows,
  this machine, local paths, local services or files not in git.
- "Works on another computer" needs a test from a fresh clone on that setup.
  If not tested, say "not verified".

## Safety
- Test with synthetic data. Do not change live records or send messages.
- Never commit secrets or .env files.

## How to talk to me
- Short and direct. Challenge me when I am wrong and say why.
