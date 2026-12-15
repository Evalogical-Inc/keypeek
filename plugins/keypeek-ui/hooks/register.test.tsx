import { expect, test } from 'claude-code/testing'

const REASON =
  "🔐 𝗞𝗘𝗬𝗣𝗘𝗘𝗞 · ⚠️ HIGH RISK · Bash → .env.local (dotenv: API keys, DB URLs, passwords). Its contents go into the model's context. Allow only if you mean to share it."

const PANE = {
  plugin: 'keypeek-ui',
  component: 'Pane',
  requestId: 'keypeek',
  props: {
    title: 'keypeek',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('a keypeek ask shows as a card in the pane, then as allowed once the call runs', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('tool.check', () => ({ decision: 'ask', reason: REASON, hook: 'PreToolUse' }))
  on('tool.run', () => ({ result: {} }))

  const v = await $.tool.check({ tool: 'Bash', input: { command: 'cat .env.local' }, tool_use_id: 't1' })
  expect(v.decision).toBe('ask') // the verdict is handed on unchanged

  let ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Bash → \.env\.local/ }))?.text).toBe('Bash → .env.local')
  expect((await ui.find({ type: 'Text', text: /HIGH RISK/ }))?.text).toBe('⚠ HIGH RISK')
  expect((await ui.find({ type: 'Text', text: /dotenv/ }))?.text).toBe('dotenv: API keys, DB URLs, passwords')
  expect((await ui.find({ type: 'Text', text: /Waiting/ }))?.text).toBe('● Waiting for your answer')
  await ui.unmount()

  await $.tool.run({ tool: 'Bash', command: 'cat .env.local', tool_use_id: 't1' })
  ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /●/ }))?.text).toBe('● Allowed')
  await ui.unmount()
})

test('verdicts that are not keypeek leave the pane empty', async ($, on) => {
  on('tool.check', () => ({ decision: 'ask', reason: 'Bash(rm:*) needs approval' }))
  await $.tool.check({ tool: 'Bash', input: { command: 'rm x' }, tool_use_id: 't2' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /No guarded calls/ }))?.text).toMatch(/^No guarded calls yet/)
  await ui.unmount()
})

test('terminal: a keypeek card is drawn above the permission prompt', async ($, on) => {
  const ui = await $.ui.mount({
    plugin: 'keypeek-ui',
    component: 'Ask',
    requestId: 'site:ask:t3',
    surface: 'terminal',
    props: { tool: 'Bash', input: { command: 'cat .env.local' }, tool_use_id: 't3', reason: REASON },
  })
  expect((await ui.find({ type: 'Text', text: /KEYPEEK/ }))?.text).toBe('🔐 KEYPEEK · HIGH RISK')
  expect((await ui.find({ type: 'Text', text: /^Effect/ }))?.text).toBe("Effect: Its contents go into the model's context")
  await ui.unmount()
})
