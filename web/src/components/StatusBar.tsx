import { Button, Spinner, Text, XStack, YStack } from 'tamagui'
import { palette } from '../theme'
import type { JobStatus, Progress } from '../types'

interface Props {
  status: JobStatus | 'idle'
  progress: Progress
  error?: string | null
  noteCount: number
  duration?: number
  onDownloadMidi: () => void
  onExport: () => void
  onSheets: (quantized: boolean) => void
}

export function StatusBar({
  status,
  progress,
  error,
  noteCount,
  duration,
  onDownloadMidi,
  onExport,
  onSheets,
}: Props) {
  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.completed / progress.total) * 100)) : 0
  const busy = status === 'running' || status === 'queued'
  const done = status === 'done'

  return (
    <YStack
      backgroundColor={palette.panel}
      borderTopWidth={1}
      borderTopColor={palette.border}
      paddingVertical="$3"
      paddingHorizontal="$4"
      gap="$2"
    >
      {/* 进度条 */}
      <XStack alignItems="center" gap="$3">
        <XStack
          flex={1}
          height={6}
          backgroundColor={palette.panel2}
          borderRadius={3}
          overflow="hidden"
        >
          <XStack
            height="100%"
            width={`${done ? 100 : pct}%`}
            backgroundColor={status === 'error' ? palette.err : palette.accent}
            borderRadius={3}
            animation="bouncy"
          />
        </XStack>
        <Text fontSize={11} color={palette.muted} fontFamily="monospace" width={92} textAlign="right">
          {status === 'error'
            ? '失败'
            : done
              ? `${noteCount} 音符`
              : busy
                ? `${pct}%`
                : '就绪'}
        </Text>
      </XStack>

      {status === 'error' && error && (
        <Text fontSize={12} color={palette.err} numberOfLines={2}>
          {error}
        </Text>
      )}

      {/* 状态行 + 操作 */}
      <XStack alignItems="center" gap="$3">
        {busy && <Spinner size="small" color={palette.accent} />}
        <Text fontSize={12} color={palette.muted} flex={1} numberOfLines={1}>
          {status === 'running'
            ? `转写中… 已出 ${noteCount} 音符${duration ? ` · ${duration.toFixed(0)}s` : ''}`
            : status === 'queued'
              ? '排队中…'
              : done
                ? `完成 · ${noteCount} 音符${duration ? ` · 耗时 ${duration.toFixed(1)}s` : ''}`
                : status === 'error'
                  ? '转写失败'
                  : '等待音频文件'}
        </Text>

        <Button
          size="$2"
          disabled={!done}
          opacity={done ? 1 : 0.4}
          backgroundColor={palette.panel2}
          borderColor={palette.border}
          borderWidth={1}
          color={palette.ink}
          hoverStyle={{ backgroundColor: palette.borderSoft }}
          onPress={onDownloadMidi}
          fontSize={12}
        >
          下载 MIDI
        </Button>
        <Button
          size="$2"
          disabled={!done}
          opacity={done ? 1 : 0.4}
          backgroundColor={palette.panel2}
          borderColor={palette.border}
          borderWidth={1}
          color={palette.ink}
          hoverStyle={{ backgroundColor: palette.borderSoft }}
          onPress={onExport}
          fontSize={12}
        >
          导出选项…
        </Button>
        <Button
          size="$2"
          disabled={!done}
          opacity={done ? 1 : 0.4}
          backgroundColor={palette.accent}
          color={palette.bg}
          fontWeight="600"
          hoverStyle={{ backgroundColor: '#5FE6FF' }}
          onPress={() => onSheets(true)}
          fontSize={12}
        >
          乐谱 PDF
        </Button>
      </XStack>
    </YStack>
  )
}
