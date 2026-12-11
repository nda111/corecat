// Which app the components are in: its name, for what they keep in the browser's storage under the app's own keys (a side panel's
// width: `<app>:side:<id>`), as each app's own keys have always been. Said once, before anything is shown: setApp('pdfcat').
let name = 'corecat'

export function setApp(app: string) {
  name = app
}

export const appName = () => name
