# Official plugins for Nox

Nox is a desktop app for working with many Claude Code sessions. A plugin is a panel or a theme in it that somebody made. The ones
in this repository are under **Browse** in Nox: Settings, Plugins.

| Folder | What it shows |
| --- | --- |
| [github-pipeline](plugins/github-pipeline) | The pipelines of the repository you are in, a line for each branch, and what runs in your others |
| [rose-pine](plugins/rose-pine) | A theme: dark, with soft pine, rose and gold |
| [todo](plugins/todo) | What you still have to do, for each repository, in your own order |

## Add yours

1. In Nox: Settings, Plugins, "New plugin…". The folder that it makes has a `README.md` with all that a plugin can do.
2. Put the folder in `plugins/` here. Its name is the `"id"` in `plugin.json`.
3. Fill in `plugin.json`: `"type"`, which is `"panel"` or `"theme"`, and `"platforms"`, which names every system that it works on: `"windows"`, `"wsl"`, `"linux"` or `"macos"`. Next to what the guide asks for, this list also wants `"description"` and `"author"`, which is your name on GitHub.
4. Add a `preview.png` of the panel, at most 1 MB and 2000 × 4000 pixels. A theme needs none.
5. Run `npm run build`, which needs Node 24 and nothing else, and open a pull request.

Every pull request is checked automatically, and then somebody reads the plugin before it is merged. So keep the code
readable: no minified files.

For an update, change the files and raise `"version"`. Nox installs it by itself. When it wants to see or do more than
before, Nox asks each user first, and they keep the old version until they agree.

## What a plugin has to keep to

- It says in its description what it does, and asks for no more than that needs.
- At most 100 files and 10 MB. The kinds of files are in [scripts/check.ts](scripts/check.ts).
- It brings everything itself. Nox lets no plugin load anything from the internet.

## Something wrong with a plugin?

Open an issue. A plugin that does harm goes in `blocked.json`, and Nox then turns it off for everybody who has it. The
address says where it came from, and the content what is in it:

```json
[{
  "address": "github.com/owner/repository",
  "content": "0123456789abcdef0123456789abcdef01234567",
  "reason": "One line that users get to read"
}]
```

One of the two is enough, but give the address whenever there is one: Nox up to 0.5.0 skips an entry without it. A plugin from
this repository always needs its address, which is `github.com/jesper-chr/nox-plugins-official/<id>`.

The content also finds a copy of the plugin at another address. It is Git's name for the folder with the plugin, which this
prints in a clone of its repository:

```sh
git rev-parse <commit>:<folder>
```

Leave out the folder, but not the colon, when the plugin is the whole repository. The content finds only that version: when any
file in the folder changes, it is another one. So add an entry for each version that does harm.

## How it works

The rules for `plugin.json` are those of Nox itself. The files in [scripts/nox](scripts/nox) are a copy of them that a script
of Nox makes after a release, so leave those as they are in a pull request.

`npm run build` checks all plugins and makes `site/`: an `index.json`, and every file under its SHA-256. GitHub Pages
serves it after each merge. Nox downloads from there and compares size and SHA-256 of every file.
