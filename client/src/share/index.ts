// Shared data and the mailbox, for any app with sync (its plugin made with sync=True): the server's API, typed; one sync engine per
// share; the account's data and the shares' parts told apart; the shares and the mailbox kept up to date for the page. The sharing
// UI (dialogs, badge, chips) is @corecat/ui/share. (Made in tabcat 2.0, for bibcat and the others too: see each file.)
export * from './api'
export * from './streams'
export * from './split'
export * from './flat'
export * from './live'
