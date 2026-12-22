# Markdown Tagger

A VS Code extension for marking up Markdown files. Tag what needs changing, then copy all your notes as one prompt and paste it into Claude. Works on Mac and Windows.

Nothing is sent anywhere. The only output is your clipboard, and your `.md` files are never edited.

## Install

1. In VS Code, open the Extensions panel.
2. Click the `...` menu at the top, then **Install from VSIX...**
3. Pick `markdown-tagger-1.1.0.vsix`.

## Use

1. Open a Markdown file and select the text that needs changing. With nothing selected, the current line is used.
2. Right-click and choose **Tag for Claude**, or press `Ctrl+Alt+T` (`Control+Option+T` on a Mac).
3. Pick what should change (Fix, Rewrite, Shorten, Expand, Update, Remove, Add after, Question) and type a note.
4. Press `Ctrl+Alt+C` (`Control+Option+C` on a Mac), or click the copy button at the top right, and paste into Claude.

The tag icon in the side bar lists every tag. From there you can jump to, edit or delete tags, preview the prompt, set an overall instruction, or copy the notes from all tagged files at once.

**Spotted for you** lists likely problems the extension found by itself: leftover TODOs, broken heading links, empty links, missing alt text, skipped heading levels, empty or repeated sections, repeated words, uneven tables and unclosed code blocks. Tag them or ignore them. They also show as squiggles with a quick fix.

## Good to know

- Tags move with the text as you edit. If tagged text is changed on disk, for example by Claude, its tag is ticked off and no longer copied. A note on a blank line follows the lines around it, and is ticked off once something is written there.
- Tags are kept by VS Code on each computer. They don't sync between computers.
- Very large files (over 300,000 characters) are not checked for problems. Tagging still works.
- Tags on a file you haven't saved yet are lost if you close it without saving.

## Settings

- `mdTagger.fileText`: how much of the file goes into the prompt.
  - `around` (default): only the parts around each tag, so the prompt stays short. In a chat, Claude gives back just the new text for each note.
  - `whole`: the whole file. Claude can then give back a complete updated file.
  - `none`: only the notes. Shortest, for a Claude that can open the file itself, such as Claude Code.
- `mdTagger.spotProblems` (on): look for likely problems.

## Develop

- `node test/core.test.js` tests the logic. `node test/run.js` runs the extension in a real VS Code with a throwaway profile.
- `npm run package` builds the `.vsix`.
