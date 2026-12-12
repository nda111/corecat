// The sharing UI, for any app with shares (no app's own data in it: what's app-specific comes through ShareUiConfig and props).
//
//   <ShareUiProvider config={{ live, lang, confirm, words: { … }, symbol: (s) => <Sym symbol={s} /> }}> … </ShareUiProvider>
//   <MailBadge />   <MailboxDialog open onClose />   <ShareButton root onOpen />   <RoleChip role />
//   <ShareDialog open onClose root={{ id, name, symbol, share }} onShare onLeave />
export { ShareUiProvider, useShareLive, useShareUi, type ShareUiConfig } from './context'
export { MailboxDialog } from './MailboxDialog'
export { ShareDialog, type ShareRoot } from './ShareDialog'
export { Avatar, MailBadge, RoleChip, ShareButton, sharedWithOthers, useMailCount, useShareRow } from './parts'
export { en as enWords, ko as koWords, type WordKey } from './words'
