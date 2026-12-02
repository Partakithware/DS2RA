# Dungeon Siege 2 Remastered community archive

## Posting an update
1. Copy `template.json` into the `content/` folder.
2. Rename it to the next number: `0008.json`, `0009.json`, and so on.
3. Set `type` to `release`, `changelog`, `screenshot` or `link`, fill in the fields, delete unused lines.
4. Commit. The site updates in about a minute.

Numbers should stay in order. The site reads `0001.json` upward and tolerates small gaps (up to 24 missing numbers in a row).
Screenshots: upload the image to `images/` and set `"image": "images/your-file.jpg"`.
Site name, links and About text live in `site.json`.


## User mods (`users/`)
Community members can post their own mods under the **User Mods** tab.

Each user gets a folder named after them, using the same layout as the main archive:

```
users/
  users.json            <- list of approved folder names (owner edits this)
  Hades@DK/
    profile.json        <- optional: display name, bio, link
    content/0001.json   <- posts, numbered exactly like the main content/ folder
    images/             <- screenshots for that user
```

**Adding a user (owner):** create `users/<name>/content/` and add the name to `users/users.json`.

**Posting (user, via pull request):**
1. Copy `template.json` into `users/<name>/content/` and rename it `0001.json`, `0002.json`, and so on.
2. Same `type` values as the main archive: `release`, `changelog`, `screenshot`, `link`.
3. Screenshots: put the image in `users/<name>/images/` and set `"image": "images/your-file.jpg"` (paths are relative to the user's own folder).
4. Open a pull request. Only touch your own folder.

`profile.json` is optional: `{ "display": "Name", "bio": "Short text", "url": "https://...", "urlLabel": "My page" }`

User posts only appear in the User Mods tab; they do not affect Downloads, Changelog, Gallery or Resources.
