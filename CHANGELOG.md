# Changelog

What changed in each release of corecat. Its four packages (`corecat-server`, `@corecat/ui`, `@corecat/client`,
`@corecat/extension`) have one version together. Each release's files (the server's wheel, the three packages' `.tgz`) are on
[GitHub Releases](https://github.com/nda111/corecat/releases).

## 1.13.0 (2027-01-01)

askcat comes to every app: an app can give the model tools, ask the person about each change on a card (with a small form to narrow
it), undo a whole plan in one press, and bring its own Agent Skills. Each app has the same command window, with askcat's cat sitting at
the bottom right. This one release also has what was made as 1.8.1, 1.9.0, 1.10.0, 1.11.0 and 1.12.0, none of which was released
alone.

New in 1.13.0:

**corecat-server**
- Fixes:
  - An undo or redo that changed nothing no longer marks the step done or undone, so it can be tried again. One that changed only
    part leaves the step "partly" done: pressing Undo or Redo again goes on with what's left, and nothing is done twice.
- `core.fetch(url, most=, seconds=, headers=, app=)`, giving the answer's headers too: fetching from the web for an app's server side, safely. It fetches only from the
  public internet (checked after the name is looked up, and again at each redirect), with a size cap and a time limit, and
  corecat's own User-Agent.
- `store.delete_versions`: a file's earlier versions deleted, one or all (`DELETE /api/<app>/store/{node}/versions[/{obj}]`); their
  content goes at the next tidy.
- `@app.token_allows`: an app decides what its own tokens (an extension's, a program's) may do on corecat's routes under its path
  (store, sync, shares, mail, _ask, _steps). `App(ask_tokens=True)`: its tokens may ask askcat; without it, only its pages may.
- A tool's `label` ({en, ko}), shown to people in place of its name. A skill's title and description for people, in English and
  Korean, from its `metadata` (`title`, `title-ko`, `description-ko`).
- Tools answered by a page: `app.page_tool(...)` gives askcat what only an app's page can do (pdfcat's work on the open PDF, tabcat
  opening tabs). The server asks the account's open page of the app used last (on the screen, or asking askcat: so the page a run
  was asked from, not one opened later elsewhere), and the tool says to open the app when none is. What it
  changed is one step, which the app's `@app.undo` may hand back to a page (`core.on_page`). A long one (OCR) may take up to 600
  seconds while its page says it's still at it.
- Sharing for an app's tools, as its pages can: `core.share_role` (giving back the role it replaced), `share_remove` (also leaving),
  `share_cancel_invite`, `share_end`, and `core.mail_answer` (accept or decline an invite); and to read them, `core.share_people` and
  `core.mail_read`. `core.store.put_file`: a file from bytes
  in one call, for an export. A tool of kind `lasting` can't be a step; its card says it can't be undone.
- A card's `marks` (the ids of what it would change, for the page to mark) and the view block `changes` (many things × their fields,
  each change ticked, or a row's own choice). A field of kind `secret` (a password typed on the card: masked, never shown back,
  for the tool alone), and a choice's option with a small picture of itself; a choice may have a single option. A context part `scope` (what the person is looking at, by reference) and `ref` on any
  part. `POST /api/<app>/_ask/keep`: a chat asked not to be kept, kept after all.
- Choosing the model: `GET /api/<app>/_ask/models` lists the models that can answer there for the person (from askcat's `models()`:
  50 at most, the default always one of them; none from an askcat without it), and a question may name one (`model`); a run's
  state says which model answered. A model marked `external` (it runs outside this server) is told so to the page.
- Skills for the command window's "/" menu: `GET /api/<app>/_ask/skills?needs=&q=&lang=` (askcat's `skills()`: those of this app or
  everywhere that fit what the window's context gives, pinned first, then the recently used, 50 at most), and `skill: {name, input}` on
  a question. An app's built-in skills are its Agent Skills, with `metadata: needs:` (document, page, selection or items) and
  `apps: everywhere`, given in `shown`.
- How hard the model thinks: a model may list the levels it takes (`effort`), and a question may say one (`effort`).
- The page's own view tools: a question may bring `page` (the tools of the page it's asked from that only change what's shown:
  going to, scrolling, zooming, opening, finding), given to askcat as `asking.page`; the run calls them back (`page_calls` in its
  state) and the page answers (`POST /api/<app>/_ask/{run}/page`). Only from the person's own page: a token limited to some apps
  brings none and can't answer.
- A model's `group` ('server' or 'cloud', its company the `provider`), and `others` in `_ask/models`: the known providers not
  connected yet, each how it's connected and where in askcat's page.
- Going back in a chat: `GET` and `POST /api/<app>/_ask/chats/{chat}/rewind` (what going back to before a question would do, the
  changes after it with whether each can be undone; then done, those chosen undone first) and `…/rewind/restore` (undone again).
  Only from the person's own page: a token limited to some apps is refused.
- `core.on_page` called on the bus's own loop says so at once (call it from a worker thread), rather than waiting for nothing.

**@corecat/ui**
- The window closed, a short answer (going somewhere, reading, small changes; two lines at most, no card) is told in the cat's
  bubble, its links working, rather than opening the window again: it fades after a while (the pointer over it holds it), a click
  opens the window at it, Escape and Back put it away. The page's done lines are in its language, its own words with what was
  asked filled in.
- The command window is wholly askcat's colour in every app: its menus (drawn elsewhere in the page) too, their picked and active
  rows, the "/" menu, focus, a card's checks, links; never the app's own.
- In a narrow window (320 px), the field's chips give way first, their words cut short, so Send never leaves the box.
- The window's model menu: this server's models first; then the cloud's, a submenu a company (beside it on a computer, on hover or →;
  in its place on a phone, Back going up first); then the providers not connected, each opening askcat's page at its connect step
  in a new tab. `ChoiceMenu` takes `sub` on a choice for that, and `more` for rows under a heading at its foot.
- The command window's "/" menu: "/" typed first opens it at once with every command and skill, each "/name — what it does", the
  commands first; typing finds them by the English name and by their words in either language; arrows, Enter or Tab, Escape (Back
  on a phone). Commands: /new, /history, /model [name] (picks it), /effort [low|medium|high] (a chip by the model's for a model that
  takes it, kept per chat), /rewind (back to an earlier question: it and those after go, its words come back to the field, the
  changes after it undone too if they can be; one Undo brings it all back), /undo, /close, /skills, /help; one that can't be used
  now is greyed with why. A skill picked is a chip in the field, what's typed after it its input; picking one chooses the scope it
  needs (`ScopeItem.needs`). Pinned skills are among the suggestions. At the menu's foot: Make a skill, Manage skills. It grows up
  from the field as what's found changes, nothing under it moving. It runs up from the
  field: the best match nearest it, the commands nearest, the skills above, each group's heading under its rows, so what's near the
  field stays put as the words narrow it. ↑ goes up through every row, ↓ back down and on to the foot's buttons, round again at the
  ends, each scrolled smoothly into sight; Home the first, End the furthest; the pointer sets the row only once it moves.
- The "/" menu, the model menu and the effort menu for a page's own field (askcat's chat page): `useSlash` (the field's text,
  commands and skills given, what's sent told back), `ModelMenu` and `EffortMenu` (the models and the choice given). They ask
  nothing themselves.
- `CommandWindow` (`@corecat/ui/ask`): askcat in every app's page, opened by its cat at the bottom right or ⌘K / Ctrl+K. Asked, the
  box flies into the cat, whose face and words follow what askcat is doing; a change grows out of its bubble as a card, marked in
  the page as it would be; done, it says so with an Undo. On a phone, a sheet from the bottom. `AskCat`: the cat alone. A file can be
  attached, from My files or the computer; a file a tool gave back can be downloaded. A chat's earlier turns are shown, and a new
  scope chosen while a chat goes on is sent with the next question. ⌘K never opens it over another dialog; an app may let ⌘K open
  it from its own fields (`shortcutIn="fields"`) and take "Continue in askcat" itself (`onContinue`, called once askcat has kept
  the chat). On a Mac only ⌘K opens it, elsewhere Ctrl+K.
  - It looks like a small chat, and it's the cat's own speech bubble: up and to the left of the cat, its tail to the cat's face (on
    a phone too; pinned, at the side as before). The cat turns its whole body to it as it opens, its head round to
    a three-quarter view with it (its face round the still round head, the far eye narrow), raised, its eyes on it,
    and back as it closes, smoothly even when opened or closed again halfway. The question in a bubble, the answer beside the cat's
    face; the scope's chips above one large field that holds Attach, the model, when to close, and Send. A card in it has a switch
    for each row.
  - After a question is sent it closes, stays, or decides (Auto, the default): a small classifier shipped with it guesses from the
    words (a change to the page: it closes; a question: it stays), and what askcat does has the last word (a card tucks it into the
    cat; an answer in words opens it again). Auto closing says so by the cat, with "Keep open".
  - The model can be chosen there, from those askcat lists, the default starred; the choice is kept for the account and the app.
    With one model its name is shown; with none, nothing.
  - A model that runs outside the server has a globe by it in the menu; picking one says, in a toast, that what's being looked at
    may leave the server (only as it's picked, not on each question).
  - A model askcat lists as locked (`locked`, `reason`: the ChatGPT plan's until askcat's page is opened once) is greyed, not to be
    picked, a lock by it; the reason once under its group's heading, "Open askcat" on the same line; the list is asked again as
    the page is come back to, the window open. askcat's tiny /unlock/ page, in a hidden frame, unlocks them quietly where it can
    (`ask.unlock()`); a question for a locked model (or one askcat refuses as locked) is never lost: unlocked and sent, else kept
    in the field with why and "Open askcat", and "Send again" once it's usable.
  - `App(site_framed=('/unlock/',))`: an app's pages at those paths may be framed by its own site's hub and apps (askcat's).
  - The changes a run gathers can be shown as one card (`card.batch`): Apply all, Apply selected, Discard, each change a row
    (grouped, with All). `views.batch(items)` makes its view from the changes' own cards and `views.batch_split` reads the answer
    back per change; `core.tools.batch(user, label)` runs the approved calls as one step per app (`call(..., batch=b)`), undone
    in one press. A tool with no card words of its own shows its label in the asked language, not its name.
  - Earlier chats: a clock in the window's head lists the account's recent chats (this app's first; found by name past 10), and
    "Asked before" shows the first few; picking one shows its turns and asks on in it (`GET /api/<app>/_ask/chats`, the
    provider's `chats()`; `ask.chats()`).
  - The window's height eases (200 ms) as what's in it changes, growing from its tail; the answer stays in sight as it comes,
    unless scrolled up (then "New" to go down); "Continue in askcat" opens its tab at the press (a popup blocker took it before).
  - The changes of one answer drawn as a timeline (`card.steps`, from `views.batch_steps`): a rail, a node per step that is its
    tick, each kind's colour on its node (changes, additions, deletions and what can't be undone, what leaves the server), all
    words to the right; across instead in a short wide window, each step's rows folded to "+n". There, the window sits beside the
    cat at the screen's whole height, and while a card waits its scopes and field step aside.
  - A tool kind `light` (a small change, added to or easily put back, in what the person has open): askcat does it at once from the
    person's own window and says so (`state.applied`): one line, one Undo for the run, a done timeline when pressed; with other
    changes, the card shows it done above them. `core.tools.batch(..., then=)` goes on with an earlier batch's steps.
    A light tool may ask for one call (`asks=fn(user, args)`: one inside something shared, say): `core.tools.light(...)` and
    card_view's `light` say whether a call may be done at once.
  - On a computer a toast closes when clicked anywhere on it (its buttons do their own); on a phone it's swiped away as before.
  - Asked with no language given, the window, AskBox and `ask.start` take the page's (`<html lang>`, else the browser's: `pageLang()`),
    not English.
  - The system's Back on a phone or tablet closes its menu, then the window, then a card (put back in the bubble, not answered),
    before the page is ever left. Opened on a touch screen, no keyboard comes up until the field is tapped, so one Back closes it.
  - Pinned open (pdfcat's reader), it looks at the scope again as the page's selection changes.
  - Escape closes it even just after a menu of the page's opened it; a dialog over it (My files' picker) closes first.
  - Attach offers My files wherever the page has a DriveHost, even one put in the page before the window.
  - Its Attach menu closes at a tap anywhere outside it: in the window, only the menu; on the page, the window too, as it would.
  - While it's open over the page (or as a phone's sheet), the app's drawer isn't pulled out by a finger from the left, so Android's
    Back swiped in from there only closes the window.
  - What opens from it (its model menu, My files' picker, a menu or dialog of the app's while it's pinned) is drawn over it, not
    under it. After a file is attached on a touch screen, no keyboard comes up by itself.
  - A card leaves out its view's summary when its head line says the same.
- Every list scrolls with the same soft bounce: menus and the copy box too, and What's new no longer has its own firm one
  (ScrollArea's `firm` is still taken, and changes nothing).
- With less motion asked, what grows and shrinks takes its new height at once.
- A dialog's close button is named in the page's language ("닫기" in Korean; `closeLabel` to say another).
- A formula copied from an answer is copied as its TeX.
- Fixes:
  - A dialog given a `ref` of the app's own kept corecat's too (React 19 makes `ref` a prop like any other), so on a touch screen
    it takes the focus as it opens and Back closes it. The same for `PasswordInput` and `Fading` (which failed with a ref).

**@corecat/client**
- `addPageView({name, about, params, done, run})`: a view tool of the page's, offered with every question asked from it; the run's
  calls to it are answered by the page at once, and the window shows what it did as a done line (`viewed`), with no Undo.
- `ask.skills()`, `skill` and `effort` on a question, a run's `turn` and `effort`, and `ask.rewindView()`, `ask.rewind()`,
  `ask.restore()`.
- `AskPart`'s `scope` kind and `ref`; a card's `app`, `tool`, `args`, `marks` and `lasting`; a run's `files`; `ask.keep(chat)`; the
  `changes` view block's types; a step's state `partly`.
- `servePageTools(app, { tools, undo })`: a page answering its app's page tools.
- `ask.models()` (the models that can answer, and the default), `model` on a question, and a run's `model` (which one answered).
- A question that couldn't start no longer leaves a rejected promise nobody waits on.

Since 1.8.0, as made for 1.12.0:

**corecat-server**
- Fixes:
  - A deleted account's number is never given to another account. SQLite gave the highest one again, so the next account made
    could be shown what was still kept under that number: the old account's entries in its security record, and files or rows of
    some apps. The highest number ever given is now kept, also as a backup is put back. An account's security record has only
    what's from its own time.
  - The account's vault (its salt, check and locked key) is given only to a hub's token, which is for every app. A token for some
    apps only, such as an extension's or an agent's, never needed it, and a stolen one could have been used to guess the vault's
    password away from the server.
  - JSON with `NaN`, `Infinity` or a number too big for a float (`1e400`) is refused (400), in every request and on the bus, and
    never kept. A browser can't read such JSON back, so one change with it would have stopped the account's sync until it was gone.
    Only a token or a program other than a browser could send it.
- Apps' tools, for askcat: `@app.tool(name, what, params=, kind=, touches=, card=, ...)` says what a model may do in the app for
  the person (`read`, `change` or `lasting`), and `core.tools` lists and calls them for an account. A tool runs as the account and
  as its own app, seeing nothing the person couldn't see there. corecat checks its arguments against its schema, holds its time
  limit (20 s by default, 120 at most), lets an account have 4 calls at once, cuts long results, and turns failures into short
  errors for the model (`ToolError`). Arguments are never written to the log. Files in a result are read through the result for as
  long as it's held, with no lasting grant. Each tool also gives MCP's hints (read only, or changing).
- Pictures in a tool's result: `Picture(bytes, 'image/png', label)` (PNG, JPEG or WebP, checked by their first bytes; 4 MB each, 4 a
  result), made for that call only and never written to the storage, so a tool can give a rendered page or a figure.
- Cards with views: a tool's `card=` may return `views.Card(text, view)`, a small form drawn by corecat from JSON (a tree of what
  will change, rows to untick, a choice, fields, a table, a summary). `corecat.views` builds views to their caps, checks them, and
  checks the person's answer against the view shown; `as_text` and `parse_text` for the terminal and MCP; `question()` and
  `QUESTION_SCHEMA` for a question the model asks. An answer only narrows what the arguments ask; ticking nothing is a no
  (`declined`), and the tool isn't run. `core.tools.card_view(...)`, and `core.tools.call(..., view=, answer=)` giving the tool
  `call.answer`.
- One step for a plan: `with call.core.step(call, label) as step:` and `step.undo(change)` for each change, then
  `Result(..., undo=step)`. The app says how to put its changes back with `@app.undo` (`user, changes, direction`), checking itself
  what changed since; it gets `/api/<app>/_steps/{id}/undo` and `/redo` (each done once: 409 `already-undone`), a tool
  `<app>_undo(step)` for the model, and its pages hear the bus event `step`. Steps are kept 7 days, in a table an older server leaves
  alone.
- A tool says whether it makes its change as one step: `@app.tool(..., step=True)`, listed as `step` (true only for an app with
  `@app.undo`), so a card can say before it runs that the change can be undone at once. An ask from a page says what it can draw
  (`asking.can`: `view`, `question`).
- Agent Skills in an app's plugin: `App(..., skills='skills')`, a folder of the package with one `SKILL.md` (and `references/`) a
  skill. Read once as the server starts, only text: a skill with scripts or other files, or past its size, is refused and logged.
  `core.tools.skills(user)` gives each with its `meta`: the rest of its frontmatter (`allowed-tools`, `compatibility`, `license`,
  `metadata`...) as the text written, which corecat gives no meaning. `core.tools.skill_file(user, app, name, path)` reads one of
  its files.
- Asking askcat from an app's page: `/api/<app>/_ask` under every app, answered by the app that provides `ask`
  (`App(provides=['ask'])`). It checks the question's context (text, pictures, the person's files the asking app may read, tabs),
  passes approvals on as the answer is written (each change asked about, every time, with the form's answer if there is one), and
  takes pictures. `GET /api/<app>/_ask/chats/{chat}` gives a chat's earlier turns. An app's own routes may no longer start with `/_`.
- An app's plugin can act for the account with the same checks as its pages: `core.sync_read` and `core.sync_put` (its synced data,
  a change numbered as a browser's and the pages told), `core.mail_send` (mail to another account; `via='askcat'` marks it as
  written with askcat, as is any mail a tool sends while askcat runs it), `core.share_start`, `core.share_invite`, `core.share_read`
  and `core.share_put`. The pages' routes go through the same code.
- New tables are kept beside the numbered database versions, so a server put back to an earlier version still opens the database.

**@corecat/ui**
- `AskBox` (`@corecat/ui/ask`): a small box in an app's page for asking askcat about what's in it (a selection, a region of a page, a
  picture, some tabs), inline, as a popover, or filling a side panel (`placement="panel"`). It is askcat's wherever it is:
  askcat's cornflower and its mark. A change askcat wants to make is shown as a card and asked about every time; nothing is
  changed by itself. The answer is drawn as Markdown, with Copy, "Continue in askcat" and the model's name. Chats go on (`chat`,
  `onChat`, New chat), with `quick` asks that send at once, `prepare` to add to a question, and `refs` making words such as
  "p. 7" buttons of the page's. In English and Korean.
- Cards with views in `AskBox`: a change may come with a small form to narrow it: a tree of what will change (added, moved, renamed,
  removed, said in words, not only colour), rows to untick, a choice, fields (text, number, date, a pick from a list), a table. Allow
  sends only what's still ticked. A model may also ask a question with the same parts (Send / Skip). No HTML, scripts or styles of
  the view's own; keys and screen readers, phone widths. A view the page can't draw shows the card's words, as before.
  `AskView`, `viewDefaults`, `answerSays`, `viewMissing` and `canDraw` are exported for askcat's own page.
- Undo in `AskBox`: what a tool did as one step is undone in one press, and redone. It says how many were left because they changed
  since. Pressed twice, or already undone in another tab or by the model, it's done once.
- `AskBox` as a popover stays on the screen: its height is kept within the window, and a card's Allow and Don't allow stay in sight
  at the foot of the answer as a long card scrolls under them. A change's mark in a tree ("+ added") never breaks onto two lines; a
  long folder name beside it is shortened instead. Each ask says what the box can draw (`can`), so askcat asks a page only what it
  draws.
- Toasts keep clear of what the app has at the bottom: an element marked `data-corecat-toasts-above` (a chat's field and its bar)
  has them above it as it grows; `<Toaster bottom={n} />` for a set height. `ChangingText` is its plain text once still, so it can
  be found and clicked by its words; it is in pieces only while it changes.
- `@corecat/ui/markdown`: an answer's Markdown (tables, code, maths with KaTeX, Korean emphasis, `refs`), with no raw HTML, no
  pictures from elsewhere, and only http(s) and mailto links. Loaded in a chunk of its own, so apps without the box don't carry it.
  Its maths is drawn by KaTeX 0.19 (with the fix for GHSA-238p-pmpm-9mq7). An app that wants `npm audit` clean adds
  `"overrides": { "katex": "^0.19.1" }` to its own package.json; with a package-lock already there, take the lock's entries (and
  folders) of `node_modules/@corecat/ui` and `node_modules/micromark-extension-math` out first, then `npm install`.
- The mailbox says "Sent with askcat" on mail askcat wrote on the sender's word.
- `Loading` can show progress, the app picking which: `progress` (0 to 1) fills a ring from the top, clockwise, with the app's name
  and the per cent below it, each digit turning as a dial's. index.html's first screen can have it too
  (`.corecat-loading-progress`, see the README). `RollingNumber`'s `by="digit"`: each digit a wheel of its own.
- `ButtonMenu` and `ChoiceMenu` give the focus back to their button as they shut, not once they've faded out, and not at all if it's
  somewhere else by then: letters typed straight after a choice went to the button.

**@corecat/client**
- `createAsk(app)`: an app's page asks askcat (`status`, `start` followed as the answer is written, `approve` with the form's answer,
  `stop`, `picture`, `turns(chat)`, `openInAskcat`, and `can`: what the page draws), a run's `steps`, and `undo(step, 'undo' | 'redo')`. The views' types and helpers
  are in `views.ts`.
- `Mail.via`: who wrote the mail on the sender's word.

## 1.8.0 (2026-12-18)

**@corecat/ui**
- `SortableTree` (`components/sortable-tree`): things in groups, and groups in groups, as a sidebar may have them.
  Each row is the app's own. They're picked as in any corecat list (a click, Ctrl and Shift, a box drawn,
  the keys, Back on a touch screen first lets go), and carried as the page's drag carries things. A drop goes into a group (the
  middle of its row, lit; held there a moment, a closed one opens), before or after a row, or, after the last in a group, as far
  out as the pointer is. Never into itself or what's in it. While one is carried, the others close up over it (and over what's in
  it, not seen meanwhile) and make room where it would go, as in any corecat list; a line in that room says how far out, after
  the last in a group. Rows that change places, by a drop or otherwise, glide there. → opens a group and goes into it; ← closes it
  and goes to its group.
  `lib/tree` keeps such a tree as a flat array: `treeOf` (children, what's shown, what's in what) and `moveIn` (a move done to it).
- `ChoiceMenu`: a choice may have `marks`, small signs at its end (a model that sees pictures, or makes them), muted, each said
  to a screen reader and told as the pointer rests on it. They're in one column down the menu (an empty place, null, keeps a sign
  in the same place in each). A choice may be `disabled`: shown, muted, not to be chosen, its marks and hint still told.
- `ButtonMenu` and `ChoiceMenu`: a finger (or a pen) opens them as a short touch is let go of, as any other button, not as it
  goes down. A touch held or moved opens nothing. The mouse and the keys open them as before.
- A menu's button pressed again while the menu fades out opens it, also when the button has an `id` of its own (it opened and shut
  at once).
- A finger lets go of what it carries where it last moved, even when the browser's pointerup carries no place of its own.
- A list with a give at its ends (`ScrollArea`) no longer pulls while a finger carries something held in it.

**@corecat/client**
- `files.upload(file, { join: true })`: if My files has a file of this content already, that one is the answer (`joined: true`) and no
  second one is made. Off by default.

**corecat-server**
- An upload may ask to join a file of the same content in My files (`join`): the account's own, open, not in the trash. Decided only
  once the whole content is there and checked, so naming a hash tells an app nothing; the app may then read that file, no more.
- A hub's page may send an app's own request headers, named `X-<app>-…` for an app that runs on the server: the
  server lets the browser send them across sites, as it does its own.

## 1.7.0 (2026-12-17)

**@corecat/ui**
- "What's new" in the sidebar's foot, right under "Install the app": a lightbulb that glows softly while there's news not yet
  opened here, and goes out once it's opened. It never opens by itself, and opens at any time. It's lit for someone who used the app
  before, and not on a browser's first visit, one with nothing of the app kept. An app gives `SideFoot` its `news`, `releases`, and
  `known` if it keeps something corecat can't see (no news: no row). `News`, and `Bulb`, `useNews` and `NewsDialog` for a page with no
  sidebar, are in `components/whats-new`. `corecatUi()` looks, in the first of each page's scripts, at what the browser had
  before the app's own code ran.
  - Its window, about 720 wide on a computer, shows the newest version's features a page each, with a picture or short video, or
    a large icon. Dots, ‹ ›, ←/→ and a swipe move between them, sliding and fading. A finger moves the page 1:1: let go past a
    third, or flicked, it goes on, else it springs back; past the first and the last it gives less the further it's pulled, and a
    move up or down stays a scroll. The last page, "Earlier", lists the versions before, and the releases' link.
  - The wheel turns its pages too, by whatever it comes from, on any screen: a notch a page; a trackpad's flick one page, never two.
    On a page that scrolls, the edges hold: what scrolls into one stops there, and a fresh push past it gives a little, stiffly,
    and goes on to the next page once pushed about three notches' worth. PageDown, PageUp and Space are as the wheel.
- `ScrollArea`'s `firm`: the same give at its ends, stiffer; what's scrolled into one stops there, with no bounce. `feelOf(el)`
  reaches a ScrollArea's feel from its scrolling element.
- Menus: a row may open a submenu (`MenuItem.items`, one level), in `ActionMenu` and `ButtonMenu`. Opened by a mouse or the keys,
  beside it (→, Enter; ← and Esc go back); opened by a finger, in its place, with a row back. `ButtonMenu` takes groups too.
- My files' menus in the apps' one order: Rename, then Move to trash alone at the end (it was "Delete"); what can't be done here
  isn't shown. On a narrow window, the sorts are in "Sort by".

`corecat-server`, `@corecat/client` and `@corecat/extension` are as in 1.6.0 (only their version changed). A server's database stays
at version 10.

## 1.6.0 (2026-12-17)

Storage for files, on the server: any size, shared between the apps and with other accounts. A new app, dbcat, is its files app.

**Please update a server on 1.5.2 or older:** this release also fixes security problems those have (see "Security" below).

**Before updating a server**
- Its database goes to version 10 at the first start (1.3.0 to 1.5.2 have 5). A server older than 1.6 doesn't open it any more. To go
  back: stop the server, put the copy made just before (`<database>.v5.bak`, beside it) in the database's place, delete the `-wal` and
  `-shm` files beside it if they're there, and start the older version. What was added or changed since the update isn't in that copy.
- An app's plugin may move its own files into the storage at that start (bibcat's PDFs and pdfcat's bookshelf do, from 2.1). The old
  files stay where they were, so they take room twice.
- Each account has 5 GB, unless the admin changes it. Files moved in by a plugin count, but aren't refused; an account over its quota
  after that can't add more until there's room, or more quota.
- Two packages more on the server, Pillow and pypdfium2, for the small pictures of files.
- The server's files become readable by its own user only, once, at the first start: its data folder, the database and its backups,
  the store, the apps' folders. Another program that read them as another user (a backup job, say) needs to run as the server's user;
  or give it access again after that start, which is then left as it is. Folders you chose yourself keep their mode.
- The first account is made at `http://localhost:<port>` on the server's computer, or at an address known for the server's
  (`public_url`, its name on the tailnet or the local network). Behind a proxy of one's own, say `public_url` first.

**corecat-server**
- Storage, at `/api/<app>/store`:
  - Uploads in blocks of 1–8 MB, each kept once for an account, so one cut off goes on where it stopped. Earlier versions (the last
    10, or 30 days' worth, whichever is more), the trash (30 days, or what the admin sets; each thing
    in it says when it goes for good, `goes`), stars, recent files, small pictures of images and PDFs, search by name, and each
    folder's size.
  - The person's files are in one place, My files. An app that picks from it (`App(picks=True)`) may see names and small pictures, and
    reads a file only once it's picked. It changes only what it made, or what was picked to be changed, and says where it uses a
    file, so that's told before the file goes to the trash. The files app (`App(drive=True)`) reaches everything.
  - Shares with other accounts, to look or to edit, with mail about it; links anyone can open, with a password and an end date if
    wanted. The one a folder is shared with isn't told the names of the folders above it.
  - Files may be locked in the browser with the vault, their names too: the server can't read them, make pictures of them or open
    them by a link.
  - Every hour the server empties the old trash, deletes what nothing uses, checks blocks for damage and copies new ones to the folder
    the admin chose.
- The admin page has Storage: each account's use and quota, the copy folder, the checks run at once, and moving the files to another
  disk while the server runs. With that disk not connected, files wait and nothing is taken for lost.
- The admin page fits a phone, its apps are cards with their logos, and the server's pages cut no long name or address short.
- A refusal by the server's guard (too many requests, say) can be read by the page that asked, rather than seem an unreachable server.
- Files are served with care: only pictures, sound, video, PDFs and texts are shown at the server's address, all else is a download,
  and none of them can run anything there. An address of a file ends at once when its share or link is taken back. In a folder shared
  to edit, only the owner locks files, and an editor moves things only within it.
- For a plugin: the hook `store_ready`; `store.ingest` to put a file in, refused if it would leave the disk under its floor
  (`DiskFull`, a 507; `store.fits` asks before, and the admin page says whose files wait); `store.hold`, room for files it keeps
  itself; `store.goes`, when a file in the trash goes for good; `corecat.served.file_answer`, how to send a person's file;
  `App(color=...)` for the look of its links' page.

**Security** (in corecat-server; 1.5.2 and older have these problems)
- Wrong passwords are slowed for each account, not only for each address they come from.
- The server's data, its database and its backups can be read by the server's own user only; other users of the same computer could.
- The first account can be made only at an address that's really the server's, so no website can make it through the browser of
  someone on that computer.
- A request that would take too much memory is refused before it's read, and one that stops coming is given up on. A lot of synced
  data no longer takes the server's memory as it's sent back, and nothing more is synced with under 256 MB of disk free.
- A server's own site no longer sends anyone on to another site.

**@corecat/client**
- `@corecat/client/files`: the storage from an app's page. Uploads with progress, signed addresses (10 minutes) read straight from the
  server, locked files, picking, using, search, versions, shares and links.
- dbcat is one of the apps. An app with a `Record<AppName, …>` of its own gives it an entry.
- Switching account with an app open in another tab no longer loses shares there, or asks the server without a pause; a browser that
  lost them has them back by itself.
- Switching straight to another account clears the one before's data first, as signing out does; a late answer to the old connection
  doesn't end the new one.
- Told of another browser's change while an older answer is still on its way, it asks again after that one; the change used to wait
  for the next look, up to a minute.
- A send that failed is tried again after 15 seconds or as the connection is back, not over and over.

**@corecat/ui**
- `@corecat/ui/drive`: My files in any app, in dbcat's colours. A list with heads to sort by, or icons; search, recent files, uploads
  by a button or dropped on it; folders made, renamed and deleted where they are, with Undo. What changes glides or fades, thousands
  of files too. Back, Alt+← and the mouse's Back go back the way one went. A slow server is said on the folder pressed, and one that
  can't be read leaves the list as it was.
  - `pickFile()` and `pickFolder()` are its dialogs. One that saves says where on its button, shows the files there (faint; pressed,
    one gives its name) and opens where the app last saved. `DriveView` is the list by itself.
  - For an app: `onRenamed`, `onTrashed`, `onRestored` on `DriveView` and `DriveHost`.
- Long lists (`LongList`, `NearList`): only what's near sight is in the page, so thousands of rows open and scroll as ten do. A row that
  comes is painted whole while its room opens, its name too.
- One sidebar for every app (`components/app-sidebar`), `NodeShareDialog` for the storage's shares, and dbcat's theme.
- The system's Back on a touch screen, of any width: closes one thing at a time, the latest first; lets go of what's picked; and
  leaves the page only with nothing open. `useBack` takes a number for folders gone into, and what it's of (`within`), so
  that in a dialog they go before it closes. A list whose picked row says what's shown (a sidebar) gives `useList` `back: false`, or
  Back never leaves the page.
- On a touch screen a dialog opens without the keyboard, a tap no longer presses what it just opened under the finger, and a swipe
  from the screen's edge is the system's, not the drawer's.
- Arrow keys in a list inside a scroller move only the pick, without the whole list jumping.
- A box drawn to pick doesn't flicker over what it passes, and Escape puts back what was picked before.
- A dialog keeps its words until it has faded out.
- `AccountDialog`: an app can put unsaved work aside first, or say no, before switching account (`onSwitch`) or disconnecting
  (`onDisconnect`).

`@corecat/extension` is as in 1.5.2.

## 1.5.2 (2026-12-14)

Only the product's command changed (hubcat's `hubcat`); the apps needn't move to it.

**corecat-server**
- The command's menu: Esc or q in a submenu goes straight back. After something is shown, any key goes back, read as the menu
  reads keys: no line to type into, where arrows came out as `^[[A` and only Enter worked.
- Ctrl+C anywhere in the menu leaves it quietly, with the terminal as it was and exit 130, with no traceback. Ctrl+D at the username
  prompt goes back to the menu (hubcat's report 62).

## 1.5.1 (2026-12-14)

**@corecat/ui**
- A scroller pulled past an end by a finger gives again, as before 1.5.0 (a page at its top pulled down, a row at its start pulled
  across). 1.5.0's telling of which way a touch goes let the browser take the first few px for its own pan, after which the touch
  couldn't be held. Now a finger pushing out past the end, along the scroller's axis, is held from the first move; a touch going
  across is still let go (hubcat's report).

## 1.5.0 (2026-12-14)

From corecat's 58 and 60 (hubcat, the user's request).

**corecat-server**
- An app can be turned off for a while, and on again, by an admin: its data kept as it is, its tables untouched. While off, its
  API answers 503, it isn't among the apps the server tells of (`/api/core/hello`) nor on the bus, and its pages at the server's own
  site say so. The admin page has a switch beside each app (`PUT /api/core/admin/apps/<name>`); the security record has `app_off`
  and `app_on`. Kept in the settings, so the running server sees a change made in the database within a second, with no restart.
- `corecat.manage`: the product's command for looking after its server on its own computer (hubcat's `hubcat`). A menu in a terminal,
  moved with the arrow keys, under what's there (whether the server runs, the product's and corecat's versions, how it's installed,
  each app); or one thing for scripts: `status [--json]`, `apps [on|off APP]`, `update [--check]`, `start`, `stop`, `restart`,
  `logs`, and the repairs. Start, stop and logs as the product's installer runs it (systemd, launchd, Windows' Task Scheduler: the
  names the product gives). In English, or Korean by the system's language. It uses no package of its own.
- `App(..., repo='owner/name')`: where an app's releases are, for the command to tell of a newer one ("comes with the next release",
  or "waits for a person" for a new major).

**@corecat/ui**
- `scrollFeel`: a touch is a scroller's only if it goes along its axis (its first few px tell), so a sideways row inside a page that
  scrolls up and down, and the page, each take only their own. `inline: true`: such a row leaves the wheel's up and down to the
  page.

## 1.4.0 (2026-12-14)

From corecat's 53 to 57 (bibcat, tabcat and hubcat).

**corecat-server**
- The admin page shows the product's version (hubcat's, the one installed and updated), corecat's beside it when they differ. Its
  "Update and restart" waits for the product's version, so the page loads again as soon as the server is back, not after 90 s.
  `/api/core/server` says it as `product`; its `version` is corecat's, as before.

**@corecat/extension**
- `keepSites()` and `followSites()` (`@corecat/extension/sites`): the allowed sites' connection scripts are put back after the
  extension is updated or reloaded, or the browser starts. Chrome keeps the list and the permission but loses the scripts, so an
  allowed site stopped reaching the extension. They're put in the sites' open tabs too, and a site whose permission is gone is dropped.
  Call `followSites()` at the top of the background.

**@corecat/ui**
- The mailbox: an answered invite's buttons, or an app mail's, fade into the word ("Accepted", "Added"), the box's width gliding
  between them. A row with nothing to do takes no room.
- `AccountButton` and `MailButton` take a sidebar row's attributes (`data-tip-at`), `labelProps`, and `unstyled` (a plain button for an
  app that draws its rows). Their names are marked `data-rail-label` for `<Rail>`. `AccountDialog`'s `onSwitch` is called before
  switching account; what it gives back is called if the hub couldn't.
- A thing carried in a drag is a copy (`.corecat-lifted`) with its `data-*` and ids until it lands: said in the README, for apps' tests.

## 1.3.3 (2026-12-13)

**@corecat/ui**
- No thick ring, outline or coloured border shows on what has the focus, in corecat's parts or an app's:
  - corecat's parts no longer draw one;
  - styles.css keeps an app's own away too: its Tailwind focus rings and outlines, `border-ring`, and the browser's own outline.
  - An app's plain CSS that draws a shadow in `var(--ring)` on focus gets the usual border's grey; the app should take that rule away
    (tabcat's three).
- The keyboard's place in a menu is still its background. In a list, it's what's picked (the ring round the list's cursor is gone).

## 1.3.2 (2026-12-13)

**@corecat/ui**
- The mailbox's box glides one way as its last mail is deleted. "No mail" grows in as the rest folds away, and the room between the
  parts and between the rows folds with them, rather than jumping at the end (bibcat's 52; tabcat's mailbox too).

## 1.3.1 (2026-12-13)

**@corecat/client**
- `flatShares.route`: a root shared just now (the account's own until then, marked with its share now) goes to the account as its stub,
  where it goes, not as gone. Before, that came back from the server and took the whole share off the screen (bibcat's 51).

## 1.3.0 (2026-12-13)

From pdfcat's 2.0.0 report (44), bibcat's (48, 49, 50) and the user's feedback on bibcat 2.0.

**corecat-server**
- Shares are any app's. The server keeps a share's data as the app has it and doesn't look in it. The app says which root it is,
  with its name and symbol, as it shares it (`POST …/sync/shares`: `name`, `symbol`) and when they change
  (`PUT …/sync/shares/<id>/about`). tabcat 2.0's form (its root as `workspaces: [it]`, renamed by its `set` steps) is still read as
  before. Mail names the root as `root` (and still `workspace`). The server's words no longer say "workspace".
- An app's own mail: `POST /api/<app>/mail/send` (`to`, `body`: what it carries, the app's; `note`), in the other account's
  mailbox; answered in the app's word (`POST …/mail/<id>/answer`, `answer: 'added'`). A plugin may send it too (`core.send_mail`).
- The database moves to version 5 (`mail.body`, `mail.note`). A copy of it is kept first (`<name>.v4.bak`). A server from before
  this can't open it after.
- The bus: a hub says whose page it's in (`app`, as it signs in), and is sent only that app's messages. `sent` says how many it went
  to (`got`), so an ask that no page can answer fails at once rather than after its wait.

**@corecat/client**
- `flatShares` (`@corecat/client/share`): shares of flat data, a thing in several places at once (bibcat's references in
  collections). It says who owns what, each engine's part, and where a change made here goes. `shares(shape)` stays for a list of
  roots (tabcat's).
- The share API: `create(root, body, { name, symbol })`, `about(id, { name, symbol })`, `sendMail`, `answerMail`. `Mail` has
  `root`, and `body` and `note` for the app's own.
- `createSync`: `onFirst` may give back `LATER` to put the first-connect question off. This browser's data stays as it was, nothing
  is sent (status `'waiting'`), and it's asked again by `askAgain()` or the next start. `local.replace` and `local.apply` are told
  whether the engine is catching up (`{ catchingUp }`), so an app lights up only changes made elsewhere just now.
- `family`: an ask through the server that no page of the app can answer fails at once (`FamilyError('nobody')`). pdfcat's
  `toBibcat` then opens bibcat's tab at once rather than after 10 s.
- `@corecat/client/test-hub/build.mjs`: corecat's hub built for an app's own browser tests (pdfcat's and bibcat's copies can go).

**@corecat/ui**
- `@corecat/ui/account`: the account's button and dialog, one for every app (tabcat's, pdfcat's and bibcat's `Account.tsx` can go).
  Its photo is as big as the app's other sidebar icons (`--side-icon`, 16px by default).
- `components/confirm`: `confirm()` asked from anywhere, in `<ConfirmHost />`. The sharing dialogs, `KeptAside` and the account's
  disconnect use it unless the app gives its own (their `confirm` is optional now).
- `askFirst()` and `FirstConnectHost` (`@corecat/ui/first-connect`): the first-connect question, asked from the sync, shown once in
  the page.
- The sharing UI in the app's nouns (`ShareUiConfig.nouns`: "collection"; Korean particles fitted). The mailbox shows the app's own
  mail as the app says (`appMail`: its line, its button, its answer). `MailButton` and `MailIcon` put the badge on the icon's corner.
  `ShareButton` and `RoleChip` have all their look in share.css. `fillNodes`, `grows` and `useTimeAgo` are exported.
- Lists: a list whose element comes after its `useList` is called (in a dialog's content) takes drops. `carried(key)`: what a drag
  carries, as an app that picks its own way says, the selection left alone. A drop past a grid's last row is at its end.
- A menu fading out (closed by Escape, say) no longer takes the next press: pressed again at once, it opens again.

## 1.2.3 (2026-12-13)

**@corecat/ui**
- A page's first loading circle (`.corecat-loading` straight in `#root`, in `index.html`) is in the middle of the screen, not near
  the top where `#root` has no height of its own. `corecatUi()` now puts a small style first in each page's head that draws it there
  before `styles.css` has come; `styles.css` says the same.
- It fades in as the page first draws, with no wait, and fades out as the app's first drawing takes its place. Only then does what
  came fade in, under 0.4s in all, the circle turning on from where it was. Where motion is off, it's all at once, as before.
- `lib/pages` now runs before an app's own script also when the app's script is in the head.
- Apps that set `#root > .corecat-loading { min-height: 100dvh; }` themselves (hubcat, pdfcat) may drop it after moving to this.
  It's the same rule, so keeping it meanwhile is harmless. An app's own first-paint style for the circle (tabcat's) is not needed
  any more either.

## 1.2.2 (2026-12-13)

**corecat-server**
- An app's plugin may say its pages can be framed by any page, a `file:` one too (`App(..., framed=True)`): at the server's own
  site they're then sent with no `frame-ancestors`. pdfcat's extension shows its viewer in a PDF's own tab this way, which the
  site refused before ("refused to connect"). The hub's pages, other apps' and the API are as they were.

## 1.2.1 (2026-12-13)

**@corecat/ui**
- A thing lifted for a drag keeps what's drawn on its canvases (a PDF's page showed blank).
- One with no background of its own, whose look is drawn by what's in it (a rounded page cell), is carried see-through, not on a
  square card with a square shadow.
- The count beside the pointer says what's carried: Ctrl held from the press on a thing not picked said `+0`.
- A box drawn to pick shows over a dialog (it's in the top layer), for a list in a dialog.

## 1.2.0 (2026-12-13)

**corecat-server**
- The vault password can be changed on the account page, where the account's other security settings are. You type the current
  vault password, the new one twice, and your sign-in password. Nothing locked has to be locked again, in any app. "Forgot your vault
  password?" starts the vault anew there, for every app. Both are in the security activity.
- `POST /api/core/vault/change` (the account's sign-in password, and the salt the change was made from: a 409 if it changed
  meanwhile). Only from the account page, not with a hub's token. `PUT` takes the new vaults as well as 1.1.0's.

**@corecat/client**
- A vault now has a key of its own, kept locked with what the vault password gives, so the password can change without the key
  (`changePassword`). Vaults made by 1.1.0 still open, and changing their password keeps what they locked.
- `accountPage('vault')`: the address of the account page on the account's server, for an app's account dialog to link to.

## 1.1.0 (2026-12-13)

**corecat-server**
- An account's vault: `GET` and `PUT /api/core/vault` keep the vault's salt and check, with no secret, so one vault password locks
  things for every app of the account. It's made once and never changed by the server. A hub's token may use it.
- A forgotten vault password: `POST /api/core/vault/reset`, with the account's own password, takes the vault away to be made anew.
  What was locked with it stays locked for good. It's in the security record.
- The database goes to version 4 (the account's vault). A server before 1.1.0 won't open it after; the copy kept before the change
  opens with it.

**@corecat/client**
- `@corecat/client/vault`: things locked in the browser with the account's vault password before they go to the server (scrypt and
  AES-GCM, each bound to what it's about), files and texts; the vault's setup read and made through the hub; `mosaicOf`, a picture
  shown as a few blocks of its colours beside what's locked; `resetVault` for a forgotten vault password. Taken from pdfcat.
- The hub lets an app read, make and reset the account's vault (needs the hub of this release).

**@corecat/ui**
- `vault-dialog`: the dialog asking the vault password from anywhere (`askVault()`), made the first time with it typed twice, and a
  field for a form that locks as it saves. In English and Korean.
- Lists: `onMove` is told the keys held at the drop. With `copy`, holding Ctrl shows the drop as a copy: what's carried stays where
  it is, the others make room among all, the count says +, and the copies land on the new things.
- Lists in a GlideList (`places`): a drop counts the things out of sight, and what's picked out of sight is carried too. The
  GlideList takes a list's props, its ref among them.
- Lists side by side (`area`): a drop between them goes to the nearest.
- Dragged things keep where they were seen (a GlideList's items, placed by a transform, were drawn elsewhere). Ctrl, Shift and Alt
  pressed or let go while held still count at once.

## 1.0.1 (2026-12-13)

**corecat-server**
- The admin page's "Update and restart" installs the release's own list of wheels (`requirements.txt` on the product's GitHub
  release), not a build from git, and never a package looked up by name. The new version keeps what's built into its wheels,
  such as the hub's pages, and gets exactly the apps the release was tested with.
- It also works for a server installed as a uv tool (hubcat's installers), whose Python has no pip. On Windows, where a running
  server can't be replaced, the page says to run the installer again, with the command to run.
- The package says what it is on PyPI: a description, the licence file, links to the source, the problems page and this changelog.

## 1.0.0 (2026-12-13)

The first release: the core that tabcat, pdfcat and bibcat 2.0 and hubcat 1.0 are built on, taken out of the apps' 1.x code.

**corecat-server**
- One server for every app, each app a plugin with its own API, tables and pages, and the range of corecat versions it fits.
- Accounts, two-step sign-in, invitations, the admin page, backups, Tailscale and a `<name>.local` address.
- Sync: an app's data kept the same in each of an account's browsers, and shared workspaces with their roles and mail.
- The bus: the apps asking each other through the server, across devices.
- A hub or an extension connects with a token of its own (PKCE).
- A server's own site: it can serve the hub and the apps' pages itself, at its own addresses.

**@corecat/ui**
- The apps' components and look: React, Tailwind and Radix. Each app has its own colour, and they all use the same fonts
  (Archivo, Pretendard) and icons.
- Lists, menus, dialogs, a sharing dialog, a tree picker, a sidebar that folds to its rail, toasts, tooltips, and loading.
- Loading between pages in every page built with its Vite plugin: the page being left is covered, and the page that comes fades in.

**@corecat/client**
- An app's page connects through the hub once, and every app is connected. The app's page never holds the token.
- Files go up and down with their progress. An app finds and asks the other apps by whatever way is open: the server, another tab,
  or an extension.
- Sync and shares in the browser. Signing out deletes the account's data from the browser and keeps changes not sent yet for that account.

**@corecat/extension**
- What the apps' Chrome extensions share: family protocol 1, its part of the WXT config, connecting the server itself, files, the bus,
  and a server's own site.
