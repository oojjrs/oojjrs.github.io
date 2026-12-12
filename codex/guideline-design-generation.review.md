# Writing a Design.html Game Design Document

Canonical URL: `https://oojjrs.github.io/codex/guideline-design-generation.review.md`

Use these rules when creating, restructuring, recovering, reviewing, or updating `Design.html`. Also follow the [document writing rules](https://oojjrs.github.io/codex/document-writing-guideline.md). Use the current `Design.html` files in Mines and Overlord as models for the layout, with **a compact header, a table of contents on the left, and a page showing the selected topic**. Readers should be able to find and compare actual game screens, rules, assets to use, and outstanding design decisions.

## 1. References and scope

- When the user names a reference project, read its current `Design.html` directly. If Mines and Overlord are available locally, check `H:\Mines\Design.html` and `H:\Overlord\Design.html`, respectively. Locate the files if their paths have changed. Only claim to have reviewed documents you could access.
- Reuse the navigation structure, information layout, media presentation, and controls. Keep each project's contents, setting, colors, values, assets, and implementation status specific to that project. Treat author notes and outdated information in reference documents as nonbinding.
- For new documents and complete redesigns, use the page navigation described below by default. Follow any template or structure the user specifies. Keep the overall layout intact when updating just part of an existing document.
- Limit the top-level `Design.html` to the table of contents, links, and minimal shared layout. Keep design content in separate files.
- Keep only `Design.html` at the root of the document. Place all pages, sections, CSS, and JavaScript under `DesignAssets`.
- Give each page and each section its own content file, regardless of length. Never duplicate the content in the top-level file.
- Use exactly three levels, `Design.html → page → section`. Exclude subsections, additional intermediate headings, and nested `<details>` elements from sections.
- Treat each block introduced by a heading below the page title as a section. In `<details>`, the `<summary>` serves as the section heading. Keep the heading and body in one section file.
- Retain the old template's `section-group` and `section-group-body` structure only when the user explicitly requests preservation of that template.
- Permission to edit the design document covers no changes to game code or assets. Never move, delete, or regenerate original assets on your own to repair references.

## 2. What to include

- Even with permission to create a page, first present the exact wording, placement, and reason for any new text in chat and obtain separate advance approval under the [document writing rules](https://oojjrs.github.io/codex/document-writing-guideline.md). Apply the instructions below for titles, descriptions, tables, statuses, captions, filenames, tooltips, and open issues only within the approved wording and scope. Neither the need for information nor a format requirement creates an exception.

- Include the adopted design, verified implementation status, alternatives that still need review, and open issues. Keep chat transcripts, work logs, forwarded instructions, validation reports, and task boards out of the document.
- Add text to a topic or its open issues in `Design.html` only after separate approval of the exact wording and placement. Agreement on a design decision or a memory entry does not authorize new text. Do not create separate pages for chat logs or document administration.
- Use the user's explanations and corrections to guide your writing. Never copy those statements into the document. Describe only the product rules they establish, in terms readers can understand.
- Open the first page with the game's identity, core gameplay, or a representative screen. Keep writing standards, reading instructions, status legends, and file lists out of the opening.
- Exclude work sequences, generation queues, approval procedures, commit and deployment steps, guideline links, inspection logs, and notes for contributors. Describe combat phases and screen transitions as part of the game design.
- Read the current document first. Verify facts against the code, screens, and assets relevant to the change. A file's existence alone does not establish that a feature works.
- Distinguish the current implementation from the intended design. Retain adopted plans for future features. A target image alone does not establish completion. Where the two differ, briefly describe current and intended behavior separately in the relevant entry.
- Use evidence to distinguish an approved design, a mockup, a finished asset, an asset awaiting runtime integration, a partial implementation, and a fully integrated feature. Never mark a parent item complete while only part of it works. Keep the status of each item consistent between the table of contents and the page.
- Leave unconfirmed values, meanings, and reasons open. Mark decisions still needed as unresolved and identify proposals as such when the task calls for them. Explain important, verified project terms where they appear with a brief note or a `?` tooltip.

## 3. Layout and reading width

- Put a small project icon and the approved title in the header. If no real icon is available, use only the approved title. Never supply unapproved wording, including a title. Reserve the main reading area for content by avoiding large hero sections, promotional copy, and introductory banners.
- On desktop, place the table of contents on the left and the content on the right below the header. Give each its own vertical scroll area so navigation stays available on long pages.
- Default to a dark theme with distinct surfaces for the background, header, table of contents, content, tables, and images. Choose the document theme independently of the game art palette. Preserve an existing project's readable color scheme.
- Make the table of contents just wide enough for item names and short status badges. Let the main area use the remaining space while keeping prose and small tables at a comfortable reading width. Allow more room for representative screens and large visual comparisons as needed.
- Use small cards to compare similar items. Avoid enclosing each sentence or subheading in a separate card. Limit empty space and decoration to preserve information density.
- On narrow screens, adapt the table of contents to a layout such as wrapping navigation at the top and use a single column for content. Prevent fixed dimensions from clipping content and keep navigation clear of the text. Confine horizontal scrolling to the wide table itself.
- Carry over only the structure and behavior the document needs. Avoid copying project-specific pixel values, layers of CSS overrides, unused styles, and unused scripts wholesale.

## 4. Table of contents and page navigation

- Map each top-level entry in the table of contents to one page. Show only the selected page and identify the active entry visually with color or a marker and semantically with an attribute such as `aria-current`.
- List only pages in the `Design.html` menu. Automatically assemble each page's section files in reading order and display them as one continuous page. Omit section menus.
- On first entry, open the page identified by a valid URL hash. Use the default page if the hash is missing or invalid. Use the same navigation logic for table-of-contents clicks, links from other pages, direct visits with a hash, and hash changes.
- For a link to a heading within a page, show the containing page first. Expand any collapsed ancestors needed to reveal the target, then scroll to it. Native anchor scrolling alone cannot reach hidden elements reliably.
- Handle the initial scroll position consistently when switching pages. When adding, moving, or removing entries, update the table of contents, actual page order, links, and default selection together. Preserve existing anchors where possible.
- Organize the table of contents around the project's design topics, such as screens, game modes, rules, content, UI, and sound. Let each game determine its own menu and number of entries. Avoid imposing the Mines menu or the Overlord entry count, or grouping topics solely by work date or file type.
- Use page switches as tabs and collapsible sections to shorten long lists. Keep top-level pages immediately readable without requiring readers to reopen the whole page inside `<details>`.

## 5. Organizing content on a page

- Start with the page title and any necessary status. Follow with a representative screen, diagram, or brief core rule. Arrange details or comparison tables, related assets, and open issues for the topic in reading order. Omit empty template sections.
- Center screen designs on the actual screen or a target mockup. Describe the placement and role of key elements, inputs and feedback, how to enter and leave the screen, and relevant differences between empty, locked, and failure states. Distinguish mockups from runtime captures in captions.
- Show a rule's scope, conditions, behavior, outcome, and exceptions in a short table or flow diagram. Where values matter, include units, ranges, and reset conditions. Leave undecided values open.
- Show UI assets in context and compare their states at a consistent scale. Include distinctions such as default, selected, and disabled, or locked and unlocked.
- Use tables to compare related information. Size columns to their contents so long filenames and audio controls leave other columns readable. Keep long passages out of individual cells.
- Place classification criteria and legends beside the relevant table, image, or audio list. Keep them off separate document administration pages.
- Maintain each design decision in one place and link to it from related pages. Add a full asset inventory only when readers need it for lookup. Avoid duplicating every page's descriptions and statuses there.

## 6. Images and asset identification

- Prefer actual screens, asset previews, diagrams, and state comparisons to long explanations. Obtain advance approval for the exact text of even essential captions explaining a name, purpose, or status.
- Build previews and comparison figures from the relevant assets, selected images, generated candidates, screenshots, or renders. Never call an image generator just to show an existing asset. Handle requests for new artwork as separate art tasks.
- Preserve each image's aspect ratio and show the entire image. Give small icons and transparent assets a background that reveals their outlines and a scale suitable for comparison. Make screen mockups large enough to read the UI.
- When readers need to identify an asset, show the filename with its extension directly below the preview only after approval of the exact text. Even a real filename requires approval. Distinguish the filename from the title and purpose, and avoid repeating the name. If copying is available, support both clicks and keyboard input.
- Keep long directory paths, absolute local paths, byte counts, hashes, and generation or inspection metadata out of the main content by default. Put actual reference paths in `src` and `href`. Display paths only in technical tables that explicitly require them.
- Link each preview to its source file. Let readers enlarge the image in a lightbox, open the original, and close the lightbox with a button or Escape. Keep the original link functional if the lightbox is unavailable. Preserve normal link behavior for opening a new tab.
- Fit the enlarged original within the viewport while preserving its aspect ratio. Open the exact image selected, avoiding other variants and outdated candidates. Never add asset-list filename tags automatically to decorative header icons.
- Reference project assets directly at their current paths. Store approved images and media used only by the document under `DesignAssets/...`. Preserve existing valid references and avoid moving original files in bulk to conform to this convention. Exclude absolute drive paths and temporary locations such as `$Trash` from new references.
- Keep unused intermediate files out of new document asset folders. Remove outdated candidates from view. Deleting existing source files requires separate scope and authorization.

## 7. Audio, video, and animation

- For each audio track, provide playback controls in the document and show its name, where it plays, and its selection status. Disable autoplay and limit unnecessary preloading in long lists with settings such as `preload="none"`.
- Distinguish background music from sound effects and selected tracks from candidates. Include verified loop settings, duration, and channel information only when they affect a decision. Omit generation logs and full prompts from default descriptions.
- Provide playable previews that show actual video or animation in motion. Never present a still image as playable media. Briefly describe where the media appears and relevant differences in looping or state transitions.
- Keep displayed counts in sync with the actual entries. When replacing a candidate with the final file, update the preview, original link, filename, and status together.

## 8. Collapsible sections and open issues

- Show the selected page's core content immediately. Use `<details>` for secondary material that can interrupt reading, such as long asset or audio lists, supporting rules, and additional candidates.
- Collapse new secondary sections by default. Omit `open` unless the user requests it or a short summary must be visible to serve its purpose. Give each heading an identifying name and any necessary status or count.
- Place open issues for a topic in a collapsed section near the end of that page. Future ideas spanning several topics may share an open-issues page at the end of the table of contents. Leave a short table of open issues visible when it already has its own page.
- Keep candidates under review clearly distinct from adopted designs. Once a decision is final, remove concluded comparisons, rejected options, and intermediate explanations from the current text. Preserve records the user asks to keep separately according to their intended use.

## 9. Updates and verification

- Update the affected page and its associated table-of-contents entries, statuses, and asset references together. Keep content edits separate from wholesale replacements of CSS or navigation.
- When restructuring, trace every existing design item and asset to its new location to catch omissions. Preserve valid adopted rules when cleaning up outdated text.
- Check the changed HTML structure, duplicate IDs, navigation and content anchors, local media, source links, filenames, statuses, and counts against actual files and design evidence. Document edits alone do not establish that the game implementation works.
- When layout, responsive behavior, navigation, or lightbox behavior changes, or the user requests a rendered check, inspect affected desktop and narrow-screen views directly. Check changed behavior such as clipping, horizontal table overflow, page selection, direct hash navigation, enlarging and closing originals, and media playback. For content-only edits, limit verification to changed references and meaning.
- Follow [rules 4 and 5 of the document writing guidelines](https://oojjrs.github.io/codex/document-writing-guideline.md) when initializing, recording, organizing, or resuming work from memory. Put only disposable temporary and intermediate output in `$Trash`.
