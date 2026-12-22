# Markdown Tagger

A VS Code extension for marking up Markdown files. Tag what needs changing, then copy all your notes as one prompt and paste it into Claude. Works on Mac and Windows.

Nothing is sent anywhere. The only output is your clipboard, and your `.md` files are never edited.

## Install

1. Download the `.vsix` file from the [latest release](https://github.com/ai-dev-tools-productivity/markdown-tagger/releases/latest). In VS Code, open the Extensions panel.
2. Click the `...` menu at the top, then **Install from VSIX...**
3. Pick the downloaded file.

Coming from 1.1.0 or older? Version 1.2.0 has a new publisher name, so VS Code treats it as a separate extension. Uninstall the old Markdown Tagger first, or choose **Remove and Reload** when asked. Tags made with the old version don't carry over, so copy your notes before you switch.

## Use

1. Open a Markdown file and select the text that needs changing. With nothing selected, the current line is used.
2. Right-click and choose **Tag for Claude**, or press `Ctrl+Alt+T` (`Control+Option+T` on a Mac).
3. Pick what should change (Fix, Rewrite, Shorten, Expand, Update, Remove, Add after, Question, Comment) and type a note.
4. Press `Ctrl+Alt+C` (`Control+Option+C` on a Mac), or click the copy button at the top right, and paste into Claude.

The tag icon in the side bar lists every tag. From there you can jump to, edit or delete tags, preview the prompt, set an overall instruction, or copy the notes from all tagged files at once.

**Open questions and TBDs** lists everything still undecided in the file you have open: `TBD`, `TODO`, `???`, "to be decided", sentences ending in a question mark, and whatever is listed under a heading like "Open questions". Click an item to jump to it. Use its comment button to write your answer or comment, which is then copied with your other notes. Items you have commented on stay in the list with your comment beside them. Ignore the ones that aren't really open. You can also right-click an item in the file and choose **Comment for Claude**.

The **Open Document Preview** button at the top of the panel shows the formatted document beside the file.

**Spotted for you** lists likely problems the extension found by itself: leftover TODOs, broken heading links, empty links, missing alt text, skipped heading levels, empty or repeated sections, repeated words, uneven tables and unclosed code blocks. Tag them or ignore them. They also show as squiggles with a quick fix.

## Good to know

- Tags move with the text as you edit. If tagged text is changed on disk, for example by Claude, its tag is ticked off and no longer copied. A note on a blank line follows the lines around it, and is ticked off once something is written there.
- Tags are kept by VS Code on each computer. They don't sync between computers.
- Very large files (over 300,000 characters) are not checked for problems or open items. Tagging still works.
- Tags on a file you haven't saved yet are lost if you close it without saving.

## Settings

- `mdTagger.fileText`: how much of the file goes into the prompt.
  - `around` (default): only the parts around each tag, so the prompt stays short. In a chat, Claude gives back just the new text for each note.
  - `whole`: the whole file. Claude can then give back a complete updated file.
  - `none`: only the notes. Shortest, for a Claude that can open the file itself, such as Claude Code.
- `mdTagger.openItems` (on): list open questions and TBD items.
- `mdTagger.spotProblems` (on): look for likely problems.

## Develop

- `node test/core.test.js` tests the logic. `node test/run.js` runs the extension in a real VS Code with a throwaway profile.
- `npm run package` builds the `.vsix`.
- To publish a version: set it in `package.json`, describe it in `CHANGELOG.md`, build and commit the `.vsix`, then push a tag such as `v1.2.1`. GitHub creates the release with those notes and the file.

## License

[MIT](LICENSE)
