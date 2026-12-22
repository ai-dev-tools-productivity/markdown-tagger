# Changelog

## 1.2.1

### Fixed

- The side panel now says why no open questions or TBDs are listed: none were found, they are all ignored, the list is turned off, or the file is too big to check.
- The side panel now refreshes only when something in it has changed. Before, it rebuilt itself even when nothing had, and a click at that moment could be missed.

## 1.2.0

### Added

- **Open questions and TBDs**: a list of everything still undecided in the open file.
- Comments on those items, copied with your other notes.
- **Open Document Preview** button.

### Changed

- New publisher name. VS Code treats this as a separate extension from 1.1.0 and older, so tags don't carry over.

## 1.1.0

### Changed

- The copied prompt holds only the parts around each tag, not the whole file. The `mdTagger.fileText` setting brings the whole file back.

## 1.0.1

### Fixed

- Undo brings back a finished tag only at its own place.

## 1.0.0

- First version: tag text in Markdown files, then copy the notes as one prompt for Claude.
