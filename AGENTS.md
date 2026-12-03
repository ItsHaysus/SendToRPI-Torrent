# Repository workflow

For code changes:

1. Start from an up-to-date `main` branch:
   `git switch main` then `git pull --ff-only origin main`.
2. Create a focused feature branch from `main`; do not make changes directly
   on `main`.
3. Implement the change, apply the version bump described below, run the
   relevant tests and checks, and commit the change and bump on the feature
   branch. Run receiver tests from the repository root with
   `(cd receiver && python3 -m unittest -v test_receiver.py)`.
4. Push the branch with upstream tracking and open a pull request targeting
   `main`. Do not merge the pull request unless explicitly asked.
5. Once the pull request is open, switch back to `main` and run
   `git pull --ff-only origin main` so the local checkout is ready for the
   next task.

Do not discard or overwrite unrelated worktree changes. If `main` cannot be
fast-forwarded cleanly, stop and report the issue rather than force-updating
the branch.

## Versioning

Bump the version with every new change, including fixes, features, and
documentation-only changes. Include the bump in the same pull request, even
when no release is planned. Start from the current version on up-to-date
`main` and use Semantic Versioning (`MAJOR.MINOR.PATCH`):

- **MAJOR** for breaking changes to supported behavior or interfaces.
- **MINOR** for backward-compatible features.
- **PATCH** for backward-compatible bug fixes and other changes that do not
  add features or break compatibility.

Reset MINOR and PATCH when bumping MAJOR, and reset PATCH when bumping MINOR.
Apply each bump to both
`firefox-extension/manifest.json` and `safari-extension/manifest.json`.
Use the same version in the Safari app's marketing version, the release asset
filenames, and the GitHub release tag (`vMAJOR.MINOR.PATCH`).
