import {
  createMarkdownCodeSpanScanner,
  skipMarkdownBacktickRun
} from '../../../markdown/markdown-code-span-scanner'
import { getMarkdownFenceRanges } from '../../../markdown/markdown-fence-scanner'
import { isTextBlock, type NativeChatBlock, type NativeChatMessage } from '../../native-chat-types'

export const CODEX_GENUI_BLOCK_OPEN = '\uE200genui\uE202'
export const CODEX_GENUI_BLOCK_CLOSE = '\uE201'

const LEADING_HORIZONTAL_SPACE = /^[ \t]+/
const TRAILING_HORIZONTAL_SPACE = /[ \t]+$/
const ONLY_HORIZONTAL_SPACE_BEFORE_BREAK = /^[ \t]+(?=\r?\n|$)/

function findCodexGenuiBlockRanges(text: string): [number, number][] {
  const fenceRanges = getMarkdownFenceRanges(text)
  const codeSpans = text.includes('`') ? createMarkdownCodeSpanScanner(text) : null
  const ranges: [number, number][] = []
  let fenceIndex = 0
  let pos = 0

  while (pos < text.length) {
    while (fenceIndex < fenceRanges.length && fenceRanges[fenceIndex][1] <= pos) {
      fenceIndex += 1
    }
    if (fenceIndex < fenceRanges.length && pos >= fenceRanges[fenceIndex][0]) {
      pos = fenceRanges[fenceIndex][1]
      continue
    }

    const nextOpen = text.indexOf(CODEX_GENUI_BLOCK_OPEN, pos)
    if (nextOpen === -1) {
      break
    }

    const fenceStart = fenceIndex < fenceRanges.length ? fenceRanges[fenceIndex][0] : text.length
    const scanLimit = Math.min(nextOpen, fenceStart)

    if (codeSpans !== null) {
      let tick = text.indexOf('`', pos)
      while (tick !== -1 && tick < scanLimit) {
        const spanEnd = codeSpans.findSpanEnd(tick)
        if (spanEnd !== null) {
          pos = spanEnd
          if (pos > nextOpen) {
            break
          }
        } else {
          pos = skipMarkdownBacktickRun(text, tick)
        }
        tick = text.indexOf('`', pos)
      }
      if (pos > nextOpen) {
        continue
      }
    }

    if (nextOpen >= fenceStart) {
      pos = fenceRanges[fenceIndex][1]
      continue
    }

    const payloadStart = nextOpen + CODEX_GENUI_BLOCK_OPEN.length
    const closeIndex = text.indexOf(CODEX_GENUI_BLOCK_CLOSE, payloadStart)
    if (closeIndex === -1) {
      break
    }

    if (fenceStart < closeIndex) {
      // Do not pair an unclosed prose opener with a closer inside a later fenced code block.
      pos = payloadStart
      continue
    }

    const nestedOpen = text.indexOf(CODEX_GENUI_BLOCK_OPEN, payloadStart)
    if (nestedOpen !== -1 && nestedOpen < closeIndex) {
      pos = payloadStart
      continue
    }

    const blockEnd = closeIndex + CODEX_GENUI_BLOCK_CLOSE.length
    ranges.push([nextOpen, blockEnd])
    pos = blockEnd
  }

  return ranges
}

function currentLineHasContent(text: string): boolean {
  const lineStart = text.lastIndexOf('\n') + 1
  for (let index = lineStart; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code !== 32 && code !== 9 && code !== 13) {
      return true
    }
  }
  return false
}

function countNewlines(text: string): number {
  let count = 0
  for (let index = text.indexOf('\n'); index !== -1; index = text.indexOf('\n', index + 1)) {
    count += 1
  }
  return count
}

function isBlankLine(line: string): boolean {
  return line.replace(/\r$/, '').trim().length === 0
}

/** Remove complete Codex `\uE200genui\uE202...\uE201` blocks outside markdown code spans and fences. */
export function withoutCodexGenuiBlocks(text: string): string {
  if (!text.includes(CODEX_GENUI_BLOCK_OPEN) || !text.includes(CODEX_GENUI_BLOCK_CLOSE)) {
    return text
  }
  const ranges = findCodexGenuiBlockRanges(text)
  if (ranges.length === 0) {
    return text
  }

  let spliced = ''
  let cursor = 0
  let line = 0
  let justRemoved = false
  const touchedLines = new Set<number>()

  const appendChunk = (rawChunk: string, isFinal: boolean): void => {
    let chunk = rawChunk
    if (justRemoved) {
      const atLineStart = spliced.length === 0 || spliced.endsWith('\n')
      const endsWithSpace = spliced.endsWith(' ') || spliced.endsWith('\t')
      if (atLineStart || endsWithSpace || ONLY_HORIZONTAL_SPACE_BEFORE_BREAK.test(chunk)) {
        chunk = chunk.replace(LEADING_HORIZONTAL_SPACE, '')
      }
      const atLineEnd =
        (isFinal && chunk.length === 0) || chunk.startsWith('\n') || chunk.startsWith('\r\n')
      if (atLineEnd && currentLineHasContent(spliced)) {
        spliced = spliced.replace(TRAILING_HORIZONTAL_SPACE, '')
      }
    }
    if (chunk.length > 0) {
      spliced += chunk
      line += countNewlines(chunk)
      justRemoved = false
    }
  }

  for (const [start, end] of ranges) {
    appendChunk(text.slice(cursor, start), false)
    touchedLines.add(line)
    justRemoved = true
    cursor = end
  }
  appendChunk(text.slice(cursor), true)

  const lines = spliced.split('\n')
  const kept: string[] = []
  let hasNonBlankKept = false
  let skipBlank = false
  let removedTrailing = false

  for (let index = 0; index < lines.length; index += 1) {
    const entry = lines[index]
    const blank = isBlankLine(entry)
    if (skipBlank && blank) {
      skipBlank = false
      continue
    }
    skipBlank = false
    if (touchedLines.has(index) && blank) {
      if (!hasNonBlankKept) {
        kept.length = 0
      }
      const previous = kept.at(-1)
      skipBlank = previous === undefined || isBlankLine(previous)
      removedTrailing = true
      continue
    }
    if (!blank) {
      hasNonBlankKept = true
      removedTrailing = false
    }
    kept.push(entry)
  }

  if (removedTrailing) {
    while (kept.length > 0 && isBlankLine(kept.at(-1) ?? '')) {
      kept.pop()
    }
    const last = kept.at(-1)
    if (last?.endsWith('\r')) {
      kept[kept.length - 1] = last.slice(0, -1)
    }
  }

  return kept.join('\n')
}

// Keyed by block array so downstream row-content caches keep hitting across renders.
const withoutGenuiBlocksCache = new WeakMap<readonly NativeChatBlock[], NativeChatBlock[]>()

/** Strip complete Codex `genui` blocks from non-user message blocks; leave user messages untouched. */
export function withoutCodexGenuiMessageBlocks(
  message: Pick<NativeChatMessage, 'role' | 'blocks'>
): NativeChatBlock[] {
  if (message.role === 'user') {
    return message.blocks
  }
  const cached = withoutGenuiBlocksCache.get(message.blocks)
  if (cached) {
    return cached
  }
  let changed = false
  const blocks = message.blocks.flatMap((block): NativeChatBlock[] => {
    if (!isTextBlock(block)) {
      return [block]
    }
    const stripped = withoutCodexGenuiBlocks(block.text)
    if (stripped === block.text) {
      return [block]
    }
    changed = true
    return stripped.trim() ? [{ ...block, text: stripped }] : []
  })
  const result = changed ? blocks : message.blocks
  withoutGenuiBlocksCache.set(message.blocks, result)
  return result
}

/** The last block of `message` in `visibleBlocks`, or undefined when stripping dropped it. */
export function trailingVisibleBlockAfterCodexGenui(
  message: Pick<NativeChatMessage, 'role' | 'blocks'>,
  visibleBlocks: readonly NativeChatBlock[]
): NativeChatBlock | undefined {
  const rawLast = message.blocks.at(-1)
  if (!rawLast || visibleBlocks === message.blocks) {
    return rawLast
  }
  if (message.role !== 'user' && isTextBlock(rawLast)) {
    const stripped = withoutCodexGenuiBlocks(rawLast.text)
    if (stripped !== rawLast.text && !stripped.trim()) {
      return undefined
    }
  }
  return visibleBlocks.at(-1)
}
