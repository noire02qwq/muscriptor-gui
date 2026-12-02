import { useState } from 'react'
import { Button, Input, Label, Select, Switch, Text, XStack, YStack } from 'tamagui'
import { palette } from '../theme'
import { defaultExportOptions, type ExportOptions } from '../types'

interface Props {
  open: boolean
  busy?: boolean
  onClose: () => void
  onSubmit: (opts: ExportOptions) => void
}

export function ExportDialog({ open, busy, onClose, onSubmit }: Props) {
  const [opts, setOpts] = useState<ExportOptions>(defaultExportOptions)
  const [bpmText, setBpmText] = useState('')

  if (!open) return null

  const submit = () => {
    const bpm = parseFloat(bpmText)
    onSubmit({
      ...opts,
      bpm: Number.isFinite(bpm) && bpm >= 20 && bpm <= 400 ? bpm : undefined,
    })
  }

  return (
    <XStack
      position="fixed"
      top={0}
      left={0}
      right={0}
      bottom={0}
      backgroundColor="rgba(0,0,0,0.62)"
      alignItems="center"
      justifyContent="center"
      zIndex={1000}
      onPress={onClose}
    >
      <YStack
        width={420}
        backgroundColor={palette.panel}
        borderColor={palette.border}
        borderWidth={1}
        borderRadius={12}
        padding="$5"
        gap="$4"
        onPress={(e: { stopPropagation: () => void }) => e.stopPropagation()}
      >
        <Text fontSize={18} fontWeight="700" color={palette.ink}>
          导出选项
        </Text>
        <Text fontSize={12} color={palette.muted} lineHeight={18}>
          量化后导出适合导入 DAW / 制谱软件；不量化保留演奏细节。
        </Text>

        <XStack gap="$3">
          <YStack flex={1} gap="$1">
            <Label fontSize={11} color={palette.muted}>BPM（留空 = 沿用检测值）</Label>
            <Input
              keyboardType="numeric"
              placeholder="96"
              value={bpmText}
              onChangeText={setBpmText}
              backgroundColor={palette.panel2}
              borderColor={palette.border}
              color={palette.ink}
              placeholderTextColor={palette.faint}
            />
          </YStack>
          <YStack flex={1} gap="$1">
            <Label fontSize={11} color={palette.muted}>每小节拍数</Label>
            <Select
              value={String(opts.beats_per_bar ?? '')}
              onValueChange={(v: string) =>
                setOpts({ ...opts, beats_per_bar: v ? parseInt(v, 10) : undefined })
              }
              disablePreventBodyScroll
            >
              <Select.Trigger backgroundColor={palette.panel2} borderColor={palette.border}>
                <Select.Value placeholder="自动" color={palette.ink} />
              </Select.Trigger>
              <Select.Content zIndex={200_000}>
                <Select.Viewport>
                  <Select.Item index={0} value="">
                    <Select.ItemText>自动</Select.ItemText>
                  </Select.Item>
                  {[2, 3, 4, 6].map((n, i) => (
                    <Select.Item key={n} index={i + 1} value={String(n)}>
                      <Select.ItemText>{n}</Select.ItemText>
                    </Select.Item>
                  ))}
                </Select.Viewport>
              </Select.Content>
            </Select>
          </YStack>
        </XStack>

        <XStack alignItems="center" justifyContent="space-between">
          <Text fontSize={13} color={palette.ink}>量化到节拍网格</Text>
          <Switch
            checked={opts.quantize}
            onCheckedChange={(v: boolean) => setOpts({ ...opts, quantize: v })}
            backgroundColor={opts.quantize ? palette.accent : palette.panel2}
          >
            <Switch.Thumb backgroundColor={opts.quantize ? palette.bg : palette.muted} />
          </Switch>
        </XStack>

        {opts.quantize && (
          <XStack gap="$3">
            <YStack flex={1} gap="$1">
              <Label fontSize={11} color={palette.muted}>网格密度</Label>
              <Select
                value={String(opts.subdivision ?? '')}
                onValueChange={(v: string) =>
                  setOpts({ ...opts, subdivision: v ? parseInt(v, 10) : undefined })
                }
                disablePreventBodyScroll
              >
                <Select.Trigger backgroundColor={palette.panel2} borderColor={palette.border}>
                  <Select.Value placeholder="自动" color={palette.ink} />
                </Select.Trigger>
                <Select.Content zIndex={200_000}>
                  <Select.Viewport>
                    <Select.Item index={0} value="">
                      <Select.ItemText>自动</Select.ItemText>
                    </Select.Item>
                    {[
                      [4, '4分音符'],
                      [8, '8分音符'],
                      [12, '8分三连音'],
                      [16, '16分音符'],
                      [32, '32分音符'],
                    ].map(([n, label], i) => (
                      <Select.Item key={n} index={i + 1} value={String(n)}>
                        <Select.ItemText>{label}</Select.ItemText>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select>
            </YStack>
            <YStack flex={1} gap="$1">
              <Label fontSize={11} color={palette.muted}>量化强度 {opts.strength}</Label>
              <Input
                keyboardType="numeric"
                placeholder="1.0"
                value={String(opts.strength)}
                onChangeText={(v: string) => {
                  const n = parseFloat(v)
                  setOpts({ ...opts, strength: Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1 })
                }}
                backgroundColor={palette.panel2}
                borderColor={palette.border}
                color={palette.ink}
              />
            </YStack>
          </XStack>
        )}

        <XStack gap="$3">
          <YStack flex={1} gap="$1">
            <Label fontSize={11} color={palette.muted}>填补空隙（拍）</Label>
            <Input
              keyboardType="numeric"
              placeholder="0"
              value={String(opts.fill_gaps)}
              onChangeText={(v: string) => {
                const n = parseFloat(v)
                setOpts({ ...opts, fill_gaps: Number.isFinite(n) ? Math.max(0, n) : 0 })
              }}
              backgroundColor={palette.panel2}
              borderColor={palette.border}
              color={palette.ink}
            />
          </YStack>
          <YStack flex={1} gap="$1">
            <Label fontSize={11} color={palette.muted}>拍速缩放</Label>
            <Select
              value={String(opts.beat_scale)}
              onValueChange={(v: string) =>
                setOpts({ ...opts, beat_scale: parseFloat(v) as ExportOptions['beat_scale'] })
              }
              disablePreventBodyScroll
            >
              <Select.Trigger backgroundColor={palette.panel2} borderColor={palette.border}>
                <Select.Value color={palette.ink} />
              </Select.Trigger>
              <Select.Content zIndex={200_000}>
                <Select.Viewport>
                  {[0.5, 1, 2].map((n, i) => (
                    <Select.Item key={n} index={i} value={String(n)}>
                      <Select.ItemText>{n}x</Select.ItemText>
                    </Select.Item>
                  ))}
                </Select.Viewport>
              </Select.Content>
            </Select>
          </YStack>
        </XStack>

        <XStack alignItems="center" justifyContent="space-between">
          <Text fontSize={13} color={palette.ink}>裁剪前导空白小节</Text>
          <Switch
            checked={opts.trim_leading_bars}
            onCheckedChange={(v: boolean) => setOpts({ ...opts, trim_leading_bars: v })}
            backgroundColor={opts.trim_leading_bars ? palette.accent : palette.panel2}
          >
            <Switch.Thumb backgroundColor={opts.trim_leading_bars ? palette.bg : palette.muted} />
          </Switch>
        </XStack>

        <XStack gap="$3" justifyContent="flex-end" marginTop="$2">
          <Button
            backgroundColor="transparent"
            color={palette.muted}
            hoverStyle={{ backgroundColor: palette.panel2 }}
            onPress={onClose}
            disabled={busy}
          >
            取消
          </Button>
          <Button
            backgroundColor={palette.accent}
            color={palette.bg}
            fontWeight="700"
            hoverStyle={{ backgroundColor: '#5FE6FF' }}
            onPress={submit}
            disabled={busy}
            opacity={busy ? 0.5 : 1}
          >
            {busy ? '导出中…' : '导出 MIDI'}
          </Button>
        </XStack>
      </YStack>
    </XStack>
  )
}
