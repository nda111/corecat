// Whether the page has a DriveHost (1.13.0): the command window offers Attach from My files only where pickFile can be answered.
// Kept apart from the drive's code, so asking costs a page nothing.
let hosts = 0
const heard = new Set<() => void>()
export const driveHere = () => hosts > 0
export function hostCame(): () => void {
  hosts++
  heard.forEach((f) => f())
  return () => { hosts--; heard.forEach((f) => f()) }
}
export function onDriveHere(fn: () => void): () => void {
  heard.add(fn)
  return () => { heard.delete(fn) }
}
