import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { GuardEvent } from '../types'

// Display only: keypeek's own PreToolUse hook decides, this mod never changes a verdict.
// It reads the reason keypeek returned (redacted previews only) and draws it as a card.

const PANE = 'keypeek'
const BRAND = '𝗞𝗘𝗬𝗣𝗘𝗘𝗞'
const FOOTER = 'Allow only if you mean to share it.'
const events = atom({ plugin: 'keypeek-ui', key: 'events' } as const, [], { shape: 'events-1' })

// "🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞 · ⚠️ HIGH RISK · Bash → .env.local (dotenv: …). Its contents go … . Allow only …"
const LINE = /\b(HIGH|MEDIUM) RISK · (\S+) → (.+?) \(([^)]*)\)(?: \[(.*?)\])?\. (.+?)\. (.*)$/

export function parse(reason: string, id: string, tool: string, blocked: boolean): GuardEvent {
  const m = LINE.exec(reason)
  const note = (m?.[7] ?? '').replace(FOOTER, '').trim()
  return {
    id,
    tool: m?.[2] ?? tool,
    severity: m?.[1] === 'HIGH' ? 'high' : m?.[1] === 'MEDIUM' ? 'medium' : 'other',
    target: m?.[3] ?? '',
    what: m?.[4] ?? '',
    keys: m?.[5] ?? '',
    effect: m?.[6] ?? '',
    note,
    reason,
    state: blocked ? 'blocked' : 'waiting',
    at: Date.now(),
  }
}

const STATUS: Record<GuardEvent['state'], { text: string; color: string }> = {
  waiting: { text: 'Waiting for your answer', color: 'warning' },
  allowed: { text: 'Allowed', color: 'success' },
  denied: { text: 'Denied by you', color: 'subtle' },
  blocked: { text: 'Blocked', color: 'error' },
}

const setState = ($: Parameters<typeof read>[0], id: string | undefined, from: GuardEvent['state'], to: GuardEvent['state']) =>
  id ? update($, events, list => list.map(ev => (ev.id === id && ev.state === from ? { ...ev, state: to } : ev))) : undefined

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'keypeek-ui', description: 'Show keypeek guard prompts in a pane' })
    return next(e)
  })

  on('command.run', { command: 'keypeek-ui' }, async $ => {
    await $.ui.open({ id: PANE, title: 'keypeek' })
    return { text: 'keypeek pane opened.' }
  })

  // Hear keypeek's verdict on each call and keep it; hand the verdict on unchanged.
  on('tool.check', async ($, e, next) => {
    const v = await next(e)
    const id = e.tool_use_id
    if (id && (v.decision === 'ask' || v.decision === 'deny') && v.reason?.includes(BRAND)) {
      const ev = parse(v.reason, id, e.tool, v.decision === 'deny')
      await update($, events, list => [...list.filter(x => x.id !== id), ev].slice(-50))
      void $.ui.open({ id: PANE, title: 'keypeek' })
      if (ev.state === 'waiting') $.ui.toast(`keypeek: ${ev.tool} → ${ev.target} needs your OK`)
    }
    return v
  })

  // Runs only once a call was allowed.
  on('tool.run', async ($, e, next) => {
    await setState($, e.tool_use_id, 'waiting', 'allowed')
    return next(e)
  })

  // A call that ends while still waiting never ran: it was refused at the prompt.
  on('tool.call', async ($, e, next) => {
    const r = await next(e)
    await setState($, e.tool_use_id, 'waiting', 'denied')
    return r
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const list = await read($, events)
    const last = list[list.length - 1]
    const row = (label: string, value: string) =>
      value ? (
        <Box flexDirection="row" gap={1}>
          <Box width={8}><Text dimColor>{label}</Text></Box>
          <Box flexShrink={1}><Text>{value}</Text></Box>
        </Box>
      ) : null

    if (!last) {
      return (
        <Box flexDirection="column" gap={1}>
          <Text bold size="heading">🔐 keypeek guard</Text>
          <Text dimColor>No guarded calls yet. When an agent reaches for a .env file, shell history or a key, it shows here.</Text>
        </Box>
      )
    }
    const st = STATUS[last.state]
    const sev = last.severity === 'high' ? 'error' : 'warning'
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1} alignItems="center">
          <Text bold size="heading">🔐 keypeek</Text>
          {last.severity !== 'other' && (
            <Text bold color={sev}>{last.severity === 'high' ? '⚠ HIGH RISK' : 'MEDIUM RISK'}</Text>
          )}
        </Box>
        <Box flexDirection="column" borderStyle="round" borderColor={last.state === 'waiting' ? sev : 'subtle'} paddingX={1}>
          <Text bold mono>{last.tool} → {last.target || '(see prompt)'}</Text>
          {row('What', last.what)}
          {row('Keys', last.keys)}
          {row('Effect', last.effect)}
          {last.severity === 'other' && row('Reason', last.reason)}
          <Text bold color={st.color}>● {st.text}</Text>
          {last.note ? <Text dimColor>{last.note}</Text> : null}
        </Box>
        {list.length > 1 && <Text dimColor>Earlier in this session</Text>}
        {list
          .slice(0, -1)
          .reverse()
          .slice(0, 10)
          .map(ev => (
            <Text dimColor>
              {STATUS[ev.state].text.padEnd(14)} {ev.tool} → {ev.target}
            </Text>
          ))}
      </Box>
    )
  })

  // A line under the tool's row in the transcript, on every surface.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const ev = (await read($, events)).find(x => x.id === e.props.tool_use_id)
    if (!ev) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const st = STATUS[ev.state]
    return (
      <Box flexDirection="column">
        {await next(e)}
        <Text color={st.color}>🔐 keypeek · {ev.target || ev.tool} · {st.text}</Text>
      </Box>
    )
  })

  // Terminal only: a card above the permission prompt itself. The engine keeps the buttons.
  on('ui.render', { component: 'Ask' }, async ($, e, next) => {
    if (!e.props.reason?.includes(BRAND)) return next(e)
    const ev = parse(e.props.reason, e.props.tool_use_id, e.props.tool, false)
    const { Box, Text } = $.ui.resolve(e)
    const sev = ev.severity === 'high' ? 'error' : 'warning'
    return (
      <Box flexDirection="column">
        <Box flexDirection="column" borderStyle="round" borderColor={sev} paddingX={1}>
          <Text bold color={sev}>
            🔐 KEYPEEK{ev.severity === 'other' ? '' : ev.severity === 'high' ? ' · HIGH RISK' : ' · MEDIUM RISK'}
          </Text>
          {ev.target ? <Text bold>{ev.tool} → {ev.target}</Text> : <Text>{ev.reason}</Text>}
          {ev.what ? <Text>What:   {ev.what}</Text> : null}
          {ev.keys ? <Text>Keys:   {ev.keys}</Text> : null}
          {ev.effect ? <Text>Effect: {ev.effect}</Text> : null}
          {ev.note ? <Text dimColor>{ev.note}</Text> : null}
        </Box>
        {await next(e)}
      </Box>
    )
  })
}
