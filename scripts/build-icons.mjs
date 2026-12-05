// resources/icon.svg からアプリのアイコン画像を作る
// 使い方: npm run icons
import { readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const svg = readFileSync('resources/icon.svg')
const png = new Resvg(svg, { fitTo: { mode: 'width', value: 512 } }).render().asPng()

// ウィンドウ・インストーラー・exe 用（electron-builder が .ico に変換する）
writeFileSync('resources/icon.png', png)

console.log('icon written: resources/icon.png')
