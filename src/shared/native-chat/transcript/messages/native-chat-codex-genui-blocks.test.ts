import { describe, expect, it } from 'vitest'
import type { NativeChatMessage } from '../../native-chat-types'
import { nativeChatFindSource, nativeChatFindText } from '../../find/native-chat-find-text'
import { nativeChatMessageCopyText } from './native-chat-message-copy-text'
import {
  trailingVisibleBlockAfterCodexGenui,
  withoutCodexGenuiBlocks,
  withoutCodexGenuiMessageBlocks
} from './native-chat-codex-genui-blocks'

const EXAMPLE_BLOCK =
  '\uE200genui\uE202{"display_automation":{"automation_id":"Automation_example"}}\uE201'

function makeMessage(role: NativeChatMessage['role'], ...texts: string[]): NativeChatMessage {
  return {
    id: 'msg-1',
    role,
    source: 'transcript',
    timestamp: 1,
    blocks: texts.map((text) => ({ type: 'text' as const, text }))
  }
}

describe('withoutCodexGenuiBlocks', () => {
  it('strips a complete trailing genui block cleanly', () => {
    expect(withoutCodexGenuiBlocks(`Reminder scheduled.\n${EXAMPLE_BLOCK}`)).toBe(
      'Reminder scheduled.'
    )
    expect(withoutCodexGenuiBlocks(`Reminder scheduled.\n\n${EXAMPLE_BLOCK}`)).toBe(
      'Reminder scheduled.'
    )
    expect(withoutCodexGenuiBlocks(EXAMPLE_BLOCK)).toBe('')
  })

  it('strips multiple complete blocks and collapses redundant blank lines', () => {
    const second = '\uE200genui\uE202{"display_automation":{"automation_id":"Auto_2"}}\uE201'
    expect(withoutCodexGenuiBlocks(`First.\n\n${EXAMPLE_BLOCK}\n\n${second}\n\nSecond.`)).toBe(
      'First.\n\nSecond.'
    )
    expect(withoutCodexGenuiBlocks(`First.\n${EXAMPLE_BLOCK}\n${second}\nSecond.`)).toBe(
      'First.\nSecond.'
    )
    expect(withoutCodexGenuiBlocks(`${EXAMPLE_BLOCK}\n\nReminder scheduled.`)).toBe(
      'Reminder scheduled.'
    )
    expect(withoutCodexGenuiBlocks(`First.\r\n${EXAMPLE_BLOCK}\r\nSecond.`)).toBe(
      'First.\r\nSecond.'
    )
    expect(withoutCodexGenuiBlocks(`First.\r\n\r\n${EXAMPLE_BLOCK}`)).toBe('First.')
  })

  it('cleans inline horizontal whitespace around removed blocks without mangling prose', () => {
    expect(withoutCodexGenuiBlocks(`Before ${EXAMPLE_BLOCK} after.`)).toBe('Before after.')
    expect(withoutCodexGenuiBlocks(`Before ${EXAMPLE_BLOCK} ${EXAMPLE_BLOCK} after.`)).toBe(
      'Before after.'
    )
    expect(withoutCodexGenuiBlocks(`Reminder scheduled. ${EXAMPLE_BLOCK}`)).toBe(
      'Reminder scheduled.'
    )
    expect(withoutCodexGenuiBlocks(`${EXAMPLE_BLOCK} Reminder scheduled.`)).toBe(
      'Reminder scheduled.'
    )
    expect(withoutCodexGenuiBlocks(`  indented line\n${EXAMPLE_BLOCK}`)).toBe('  indented line')
  })

  it('preserves literal genui blocks inside fenced code blocks', () => {
    const backtickFence = `Example:\n\`\`\`\n${EXAMPLE_BLOCK}\n\`\`\``
    expect(withoutCodexGenuiBlocks(backtickFence)).toBe(backtickFence)

    const tildeFence = `Example:\n~~~\n${EXAMPLE_BLOCK}\n~~~`
    expect(withoutCodexGenuiBlocks(tildeFence)).toBe(tildeFence)

    const mixed = `Example:\n\`\`\`json\n${EXAMPLE_BLOCK}\n\`\`\`\n\n${EXAMPLE_BLOCK}`
    expect(withoutCodexGenuiBlocks(mixed)).toBe(`Example:\n\`\`\`json\n${EXAMPLE_BLOCK}\n\`\`\``)
  })

  it('preserves literal genui blocks inside inline code spans while stripping real blocks', () => {
    const singleTicks = `Literal: \`${EXAMPLE_BLOCK}\` stays.`
    expect(withoutCodexGenuiBlocks(singleTicks)).toBe(singleTicks)

    const doubleTicks = `Literal: \`\`${EXAMPLE_BLOCK}\`\` stays.`
    expect(withoutCodexGenuiBlocks(doubleTicks)).toBe(doubleTicks)

    const mixed = `Literal: \`${EXAMPLE_BLOCK}\`\n${EXAMPLE_BLOCK}`
    expect(withoutCodexGenuiBlocks(mixed)).toBe(`Literal: \`${EXAMPLE_BLOCK}\``)

    const backticksInPayload =
      'Done.\n\uE200genui\uE202{"prompt":"run `git status`"}\uE201\nSee `foo`.'
    expect(withoutCodexGenuiBlocks(backticksInPayload)).toBe('Done.\nSee `foo`.')

    const unmatchedBacktick = `Stray \` tick.\n${EXAMPLE_BLOCK}`
    expect(withoutCodexGenuiBlocks(unmatchedBacktick)).toBe('Stray ` tick.')
  })

  it('leaves incomplete unclosed streaming fragments untouched', () => {
    const partial = 'Reminder scheduled.\n\uE200genui\uE202{"display_automation":'
    expect(withoutCodexGenuiBlocks(partial)).toBe(partial)

    const completeThenPartial = `First.\n${EXAMPLE_BLOCK}\nSecond.\n\uE200genui\uE202{"partial":`
    expect(withoutCodexGenuiBlocks(completeThenPartial)).toBe(
      'First.\nSecond.\n\uE200genui\uE202{"partial":'
    )

    const partialBeforeFence = `Unclosed \uE200genui\uE202foo\n\`\`\`\n${EXAMPLE_BLOCK}\n\`\`\``
    expect(withoutCodexGenuiBlocks(partialBeforeFence)).toBe(partialBeforeFence)

    const partialBeforeComplete = `Unclosed \uE200genui\uE202foo\n${EXAMPLE_BLOCK}`
    expect(withoutCodexGenuiBlocks(partialBeforeComplete)).toBe('Unclosed \uE200genui\uE202foo')
  })
})

describe('withoutCodexGenuiMessageBlocks and copy/find integration', () => {
  it('leaves user messages untouched and strips complete blocks from assistant messages', () => {
    const raw = `Reminder scheduled.\n${EXAMPLE_BLOCK}`
    const userMsg = makeMessage('user', raw)
    expect(withoutCodexGenuiMessageBlocks(userMsg)).toBe(userMsg.blocks)
    expect(nativeChatMessageCopyText(userMsg)).toBe(raw)
    expect(nativeChatFindSource(userMsg)).toBe(raw)

    const assistantMsg = makeMessage('assistant', raw)
    expect(withoutCodexGenuiMessageBlocks(assistantMsg)).toEqual([
      { type: 'text', text: 'Reminder scheduled.' }
    ])
    expect(nativeChatMessageCopyText(assistantMsg)).toBe('Reminder scheduled.')
    const findSource = nativeChatFindSource(assistantMsg)
    expect(findSource).toBe('Reminder scheduled.')
    expect(nativeChatFindText(findSource!)).toBe('Reminder scheduled.')
  })

  it('drops genui-only assistant text blocks and hides them from copy/find and trailing growing block', () => {
    const genuiOnly = makeMessage('assistant', EXAMPLE_BLOCK)
    const strippedOnly = withoutCodexGenuiMessageBlocks(genuiOnly)
    expect(strippedOnly).toEqual([])
    expect(trailingVisibleBlockAfterCodexGenui(genuiOnly, strippedOnly)).toBeUndefined()
    expect(nativeChatMessageCopyText(genuiOnly)).toBe('')
    expect(nativeChatFindSource(genuiOnly)).toBeNull()

    const twoBlocks = makeMessage('assistant', 'Reminder scheduled.', EXAMPLE_BLOCK)
    const strippedTwo = withoutCodexGenuiMessageBlocks(twoBlocks)
    expect(strippedTwo).toEqual([{ type: 'text', text: 'Reminder scheduled.' }])
    expect(trailingVisibleBlockAfterCodexGenui(twoBlocks, strippedTwo)).toBeUndefined()
    expect(nativeChatMessageCopyText(twoBlocks)).toBe('Reminder scheduled.')
  })

  it('preserves code-fenced and unclosed genui blocks in copy and find text', () => {
    const fenced = `Look:\n\`\`\`\n${EXAMPLE_BLOCK}\n\`\`\``
    const fencedMsg = makeMessage('assistant', fenced)
    expect(nativeChatMessageCopyText(fencedMsg)).toBe(fenced)
    expect(nativeChatFindSource(fencedMsg)).toBe(fenced)

    const streaming = 'Reminder scheduled.\n\uE200genui\uE202{"display_automation":'
    const streamingMsg = makeMessage('assistant', streaming)
    expect(nativeChatMessageCopyText(streamingMsg)).toBe(streaming)
    expect(nativeChatFindSource(streamingMsg)).toBe(streaming)
  })
})
