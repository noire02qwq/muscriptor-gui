import { createTamagui } from 'tamagui'
import { defaultConfig } from '@tamagui/config/v5'

// 专业音频工作台风格：深炭蓝底 + 青色信号强调
// 配色令牌：bg #0D1117 / panel #161B22 / border #30363D
//           ink #E6EDF3 / muted #8B949E / accent #3DDCFF / amber #F0883E
export const palette = {
  bg: '#0D1117',
  panel: '#161B22',
  panel2: '#1C2330',
  border: '#30363D',
  borderSoft: '#21262D',
  ink: '#E6EDF3',
  muted: '#8B949E',
  faint: '#484F58',
  accent: '#3DDCFF',
  accentDim: '#1F6F82',
  amber: '#F0883E',
  ok: '#3FB950',
  err: '#F85149',
} as const

const dark = {
  ...defaultConfig.themes.dark,
  background: palette.bg,
  backgroundHover: palette.panel2,
  backgroundPress: palette.bg,
  backgroundFocus: palette.panel2,
  backgroundActive: palette.panel2,
  color: palette.ink,
  colorHover: palette.ink,
  colorPress: '#FFFFFF',
  colorFocus: palette.ink,
  borderColor: palette.border,
  borderColorHover: palette.faint,
  borderColorFocus: palette.accent,
  borderColorPress: palette.faint,
  placeholderColor: palette.muted,
  accentBackground: palette.panel2,
  accentColor: palette.accent,
}

// tamagui 的 .d.ts 声明是 react-native 风味（settings.styleCompat 只收 "react-native"），
// 而 @tamagui/config 的 web 配置传 "web"——运行时正确，这里做一次类型放行。
export const config = createTamagui({
  ...defaultConfig,
  themes: {
    ...defaultConfig.themes,
    dark,
  },
} as never)

export type AppConfig = typeof config

declare module 'tamagui' {
  interface TamaguiCustomConfig extends AppConfig {}
}
