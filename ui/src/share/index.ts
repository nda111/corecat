// The sharing UI, for any app with shares (no app's own data in it: what's app-specific comes through ShareUiConfig and props).
//
//   <ShareUiProvider config={{ live, lang, confirm, words: { … }, symbol: (s) => <Sym symbol={s} /> }}> … </ShareUiProvider>
//   <MailButton onOpen />  (or <MailIcon />, <MailBadge />)   <MailboxDialog open onClose />   <ShareButton root onOpen />   <RoleChip role />
//   <ShareDialog open onClose root={{ id, name, symbol, share }} onShare onLeave />
//   <NodeShareDialog open onClose name lang backend={nodeShares(files, id)} />   (a file or folder of the server's storage: no provider needed)
export { fillNodes, ShareUiProvider, useShareLive, useShareUi, type ShareUiConfig } from './context'
export { MailboxDialog } from './MailboxDialog'
export { ShareDialog, type ShareRoot } from './ShareDialog'
export { NodeShareDialog, type NodeMember, type NodeRole, type NodeShares } from './NodeShareDialog'
export { Avatar, grows, MailBadge, MailButton, MailIcon, RoleChip, ShareButton, sharedWithOthers, useMailCount, useShareRow, useTimeAgo } from './parts'
export { en as enWords, ko as koWords, type WordKey } from './words'
