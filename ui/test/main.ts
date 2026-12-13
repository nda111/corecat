// The app's first drawing, taking the circle's place in one go, as React's first render does (#still: the app follows the system's
// motion setting, as its settings may say)
import '@corecat/ui/styles.css'
import { setMotion } from '@corecat/ui/motion'

if (location.hash === '#still') setMotion('system')
const content = Object.assign(document.createElement('main'), { id: 'content', textContent: 'The app' })
document.getElementById('root')!.replaceChildren(content)
