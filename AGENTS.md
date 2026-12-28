# Working on Etude

## Version

Bump the version as part of any change to the app, without being asked:

| Change                                                      | Bump  | Example                   |
| ----------------------------------------------------------- | ----- | ------------------------- |
| Bug fix, small tweak, or refactor                           | patch | 1.6.1 → 1.6.2             |
| New feature, or something works differently for the user    | minor | 1.6.1 → 1.7.0             |
| Major redesign, or data from older versions no longer opens | major | 1.6.1 → 2.0.0 (ask first) |

- Bump once per commit's worth of work, not per edit. Compare with the last commit (`git show HEAD:package.json`): if the version is already higher, leave it, unless the work has grown into a bigger bump.
- Use `npm version <new version> --no-git-tag-version`, which updates `package.json` and `package-lock.json` together.
- Changes that don't reach the app (docs, tests, these instructions) don't need a bump.
- Say the new version when you report the work. This isn't permission to commit, tag or publish.

## README

Keep `README.md` true as part of the same change, without being asked:

- Update the text when a feature is added, removed or works differently, or when a button, command, folder or requirement it mentions changes. Keep its tone: short, plain, first person. Internal refactors and small fixes usually need nothing.
- Retake the images in `docs/screenshots/` that no longer look like the app. Keep the file name and the theme, and the size unless something gets cut off, and update the alt text if what it shows changed.
- `npm run screenshots` retakes all of them, with made-up data. The scenes and the data are in `tests/screenshots.mjs`; update it when a new feature should show. Look at every image afterwards. Never use the real database.
- If an image needs retaking and you can't do it, say which one.

## Checks

Run `npm run typecheck` and `npm test` after changing the app.
