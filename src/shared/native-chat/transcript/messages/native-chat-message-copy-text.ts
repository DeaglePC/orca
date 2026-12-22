import type { NativeChatMessage } from '../../native-chat-types'
import { deriveNativeChatRowContent } from '../row-content/native-chat-row-content'
import { withoutSentImagePromptMarkers } from '../images/native-chat-sent-image-prompt-markers'
import { nativeChatBlocksInOwnWords } from '../pending-sends/native-chat-stopped-before-start'
import { withoutNativeChatVisualDirectiveLines } from '../../visuals/native-chat-visual-directive'
import { withoutCodexGenuiMessageBlocks } from './native-chat-codex-genui-blocks'

/** What a message's Copy action copies: its words, less any agent visual or genui blocks. */
export function nativeChatMessageCopyText(
  message: Pick<NativeChatMessage, 'role' | 'blocks'>,
  stoppedLabel?: string
): string {
  const visibleBlocks =
    message.role === 'user'
      ? withoutSentImagePromptMarkers(message)
      : withoutCodexGenuiMessageBlocks(message)
  const { markdown } = deriveNativeChatRowContent(
    nativeChatBlocksInOwnWords(visibleBlocks, stoppedLabel)
  )
  return message.role === 'user' ? markdown : withoutNativeChatVisualDirectiveLines(markdown)
}
