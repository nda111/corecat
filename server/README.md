# corecat-server

The server core of the [CSW Studio](https://github.com/nda111/corecat) apps (tabcat, pdfcat, bibcat): accounts, two-step
sign-in, invitations, the admin page and backups; each app's data kept the same in each of an account's browsers (sync),
shares (a root of an app's data: a workspace, a collection) and the mail about them or an app's own; the bus between the apps; and each app as a plugin, with its own API, tables and pages.

It's a framework: nothing in it runs by itself. [hubcat](https://github.com/nda111/hubcat) puts it together with the apps
into one server you run yourself. To run a server, install hubcat's, not this.

Licensed under the AGPL-3.0-only.
