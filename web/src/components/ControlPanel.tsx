import type React from 'react'
import { useRef, useState } from 'react'
import { Button, Input, Label, Select, Text, XStack, YStack } from 'tamagui'
import { palette } from '../theme'

export interface ControlValues {
  instruments: string[]
  detectTempo: 'best-effort' | 'true' | 'false'
}

interface Props {
  file: File | null
  instruments: string[]
  values: ControlValues
  disabled: boolean
  onFile: (f: File) => void
  onChange: (v: ControlValues) => void
  onSubmit: () => void
}

export function ControlPanel({ file, instruments, values, disabled, onFile, onChange, onSubmit }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [instFilter, setInstFilter] = useState('')

  const toggleInst = (name: string) => {
    const set = new Set(values.instruments)
    if (set.has(name)) set.delete(name)
    else set.add(name)
    onChange({ ...values, instruments: [...set] })
  }

  const filtered = instruments.filter((n) =>
    n.toLowerCase().includes(instFilter.toLowerCase()),
  )

  return (
    <YStack
      width={300}
      height="100%"
      backgroundColor={palette.panel}
      borderRightWidth={1}
      borderRightColor={palette.border}
      padding="$4"
      gap="$4"
      overflow="hidden"
    >
      {/* 拖拽上传 */}
      <YStack
        borderWidth={2}
        borderStyle="dashed"
        borderColor={dragOver ? palette.accent : palette.border}
        borderRadius={8}
        padding="$4"
        alignItems="center"
        gap="$2"
        backgroundColor={dragOver ? palette.panel2 : 'transparent'}
        hoverStyle={{ borderColor: palette.faint }}
        onDragOver={(e: React.DragEvent) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e: React.DragEvent) => {
          e.preventDefault()
          setDragOver(false)
          const f = e.dataTransfer.files?.[0]
          if (f) onFile(f)
        }}
        onPress={() => inputRef.current?.click()}
        cursor="pointer"
      >
        <Text fontSize={32} lineHeight={38}>♪</Text>
        <Text fontSize={13} color={palette.ink} fontWeight="600">
          {file ? file.name : '拖入音频文件'}
        </Text>
        <Text fontSize={11} color={palette.muted} textAlign="center">
          {file
            ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
            : '或点击选择 · wav / mp3 / flac / m4a'}
        </Text>
        <input
          ref={inputRef}
          type="file"
          accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac"
          style={{ display: 'none' }}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            const f = e.target.files?.[0]
            if (f) onFile(f)
            e.target.value = ''
          }}
        />
      </YStack>

      {/* 节拍检测 */}
      <YStack gap="$2">
        <Label fontSize={11} color={palette.muted} fontWeight="600" letterSpacing={0.6}>
          节拍检测
        </Label>
        <Select
          value={values.detectTempo}
          onValueChange={(v: string) =>
            onChange({ ...values, detectTempo: v as ControlValues['detectTempo'] })
          }
          disablePreventBodyScroll
        >
          <Select.Trigger backgroundColor={palette.panel2} borderColor={palette.border}>
            <Select.Value placeholder="节拍检测" color={palette.ink} />
          </Select.Trigger>
          <Select.Content zIndex={200_000}>
            <Select.Viewport>
              <Select.Item index={0} value="best-effort">
                <Select.ItemText>自动（推荐）</Select.ItemText>
              </Select.Item>
              <Select.Item index={1} value="true">
                <Select.ItemText>严格（失败即报错）</Select.ItemText>
              </Select.Item>
              <Select.Item index={2} value="false">
                <Select.ItemText>关闭</Select.ItemText>
              </Select.Item>
            </Select.Viewport>
          </Select.Content>
        </Select>
      </YStack>

      {/* 乐器约束 */}
      <YStack gap="$2" flex={1} overflow="hidden">
        <XStack alignItems="center" justifyContent="space-between">
          <Label fontSize={11} color={palette.muted} fontWeight="600" letterSpacing={0.6}>
            乐器约束（空 = 自动识别）
          </Label>
          {values.instruments.length > 0 && (
            <Button
              size="$1"
              chromeless
              color={palette.accent}
              fontSize={11}
              onPress={() => onChange({ ...values, instruments: [] })}
            >
              清空
            </Button>
          )}
        </XStack>
        <Input
          size="$2"
          placeholder="筛选乐器…"
          value={instFilter}
          onChangeText={setInstFilter}
          backgroundColor={palette.panel2}
          borderColor={palette.border}
          color={palette.ink}
          placeholderTextColor={palette.faint}
          fontSize={12}
        />
        <YStack
          flex={1}
          overflow="auto"
          borderWidth={1}
          borderColor={palette.borderSoft}
          borderRadius={6}
          padding="$1"
          gap="$1"
        >
          {filtered.map((name) => {
            const active = values.instruments.includes(name)
            return (
              <XStack
                key={name}
                alignItems="center"
                gap="$2"
                paddingVertical={4}
                paddingHorizontal="$2"
                borderRadius={4}
                backgroundColor={active ? palette.panel2 : 'transparent'}
                hoverStyle={{ backgroundColor: palette.panel2 }}
                cursor="pointer"
                onPress={() => toggleInst(name)}
              >
                <YStack
                  width={14}
                  height={14}
                  borderRadius={3}
                  borderWidth={1}
                  borderColor={active ? palette.accent : palette.faint}
                  backgroundColor={active ? palette.accent : 'transparent'}
                  alignItems="center"
                  justifyContent="center"
                >
                  {active && <Text fontSize={10} color={palette.bg}>✓</Text>}
                </YStack>
                <Text fontSize={12} color={active ? palette.ink : palette.muted} flex={1}>
                  {name}
                </Text>
              </XStack>
            )
          })}
          {filtered.length === 0 && (
            <Text fontSize={11} color={palette.faint} padding="$2">无匹配乐器</Text>
          )}
        </YStack>
      </YStack>

      <Button
        backgroundColor={palette.accent}
        color={palette.bg}
        fontWeight="700"
        fontSize={14}
        height={44}
        disabled={!file || disabled}
        opacity={!file || disabled ? 0.5 : 1}
        hoverStyle={{ backgroundColor: '#5FE6FF' }}
        pressStyle={{ backgroundColor: '#2BC4E0' }}
        onPress={onSubmit}
        borderRadius={8}
      >
        {disabled ? '扒谱中…' : '开始扒谱'}
      </Button>
    </YStack>
  )
}
