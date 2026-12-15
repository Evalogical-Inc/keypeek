// One keypeek guard verdict, parsed from the reason keypeek's PreToolUse hook gave.
// Holds only what keypeek printed (redacted previews), never the tool's raw input.
export type GuardEvent = {
  id: string
  tool: string
  severity: 'high' | 'medium' | 'other'
  target: string
  what: string
  keys: string
  effect: string
  note: string
  reason: string
  state: 'waiting' | 'allowed' | 'denied' | 'blocked'
  at: number
}

declare module 'claude-code' {
  interface PluginState {
    'keypeek-ui': { events: Shaped<GuardEvent[]> }
  }
}
