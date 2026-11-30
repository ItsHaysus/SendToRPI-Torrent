# Repository workflow

For code changes:

1. Start from an up-to-date `main` branch:
   `git switch main` then `git pull --ff-only origin main`.
2. Create a focused feature branch from `main`; do not make changes directly
   on `main`.
3. Implement the change, run the relevant tests and checks, and commit it on
   the feature branch. Run receiver tests from the repository root with
   `(cd receiver && python3 -m unittest -v test_receiver.py)`.
4. Push the branch with upstream tracking and open a pull request targeting
   `main`. Do not merge the pull request unless explicitly asked.
5. Once the pull request is open, switch back to `main` and run
   `git pull --ff-only origin main` so the local checkout is ready for the
   next task.

Do not discard or overwrite unrelated worktree changes. If `main` cannot be
fast-forwarded cleanly, stop and report the issue rather than force-updating
the branch.

## Release versioning

For each release, bump the version from the latest published release using
Semantic Versioning (`MAJOR.MINOR.PATCH`):

- **MAJOR** for breaking changes to supported behavior or interfaces.
- **MINOR** for backward-compatible features.
- **PATCH** for backward-compatible bug fixes.

Reset MINOR and PATCH when bumping MAJOR, and reset PATCH when bumping MINOR.
Before building release assets, update the version in both
`firefox-extension/manifest.json` and `safari-extension/manifest.json`.
Use the same version in the Safari app's marketing version, the release asset
filenames, and the GitHub release tag (`vMAJOR.MINOR.PATCH`).
