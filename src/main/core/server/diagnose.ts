/**
 * サーバーが異常終了したとき、ログから原因を推測する。
 * 「何が起きたか」をコードで返し、画面で「どうすればいいか」を案内する。
 */
import type { Diagnosis, DiagnosisCode } from '../../../shared/servers'

interface Rule {
  code: DiagnosisCode
  test: RegExp
  /** 文に埋め込む値を取り出す */
  detail?(match: RegExpExecArray): string | undefined
}

/** 上にあるものほど、原因としてはっきりしている */
/** 古い Mod は Fabric API を昔の ID「fabric」で指定している */
const MOD_ID_ALIASES: Record<string, string> = { fabric: 'fabric-api' }
const modIdAlias = (id: string | undefined): string | undefined =>
  id ? (MOD_ID_ALIASES[id] ?? id) : undefined

const RULES: Rule[] = [
  {
    code: 'eula',
    test: /You need to agree to the EULA/i
  },
  {
    code: 'portInUse',
    test: /FAILED TO BIND TO PORT|Address already in use|BindException/i
  },
  {
    code: 'memoryTooLarge',
    test: /Could not reserve enough space for .*object heap|Invalid maximum heap size|insufficient memory for the Java Runtime Environment|Cannot allocate memory/i
  },
  {
    code: 'outOfMemory',
    test: /java\.lang\.OutOfMemoryError(?:: (.+))?/,
    detail: (m) => m[1]?.trim()
  },
  {
    code: 'javaVersion',
    test: /UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime/,
    // class file version 65 → Java 21（Java の番号 = class file version − 44）
    detail: (m) => {
      const version = /class file version (\d+)/.exec(m.input)?.[1]
      return version ? String(Number(version) - 44) : undefined
    }
  },
  {
    code: 'modClientOnly',
    test: /for invalid dist DEDICATED_SERVER|in environment type SERVER|(?:NoClassDefFoundError|ClassNotFoundException|Attempted to load class)\S*[: ]+net[./]minecraft[./]client[./]/
  },
  {
    code: 'modDuplicate',
    test: /duplicate mods?\b|DuplicateModsFoundException|is provided by multiple mods/i
  },
  {
    code: 'modMissingDependency',
    test: /Missing or unsupported mandatory dependencies|which is missing|Some of your mods are incompatible|incompatible mod set|ModResolutionException|Mod resolution failed|HARD_DEP_NO_CANDIDATE|Actual version: '\[MISSING\]'/i,
    // Fabric はメッセージを PC の言語に翻訳するので、翻訳されない行から Mod の ID を読む
    detail: (m) =>
      modIdAlias(
        /HARD_DEP_NO_CANDIDATE \S+ \S+ \{depends ([\w.-]+)/.exec(m.input)?.[1] ??
          /requires (?:any version|version \S+|\S+) of ([\w.-]+), which is missing/.exec(
            m.input
          )?.[1] ??
          /Mod ID: '([\w.-]+)'.*Actual version: '\[MISSING\]'/.exec(m.input)?.[1]
      )
  },
  {
    code: 'modConflict',
    test: /Mixin apply(?: for mod ([\w-]+))? failed|MixinApplyError|InvalidMixinException|Critical injection failure|Mixin transformation of \S+ failed/i,
    detail: (m) => m[1]
  },
  {
    code: 'worldLocked',
    test: /session\.lock|directory is already locked|DirectoryLock\$LockException/i
  },
  {
    code: 'worldLoad',
    test: /Failed to load datapacks|Errors in currently selected data packs|Exception reading \S*level\.dat|Failed to load level|Couldn't load level data/i
  }
]

/** 1つの原因あたりの、手がかりとして見せる行の長さ */
const LINE_MAX = 300
/** 原因として見せる数の上限 */
const MAX_CAUSES = 3

/** バニラ：「This crash report has been saved to:」、Forge 系：「Crash report saved to: #@!@#」 */
const CRASH_REPORT =
  /(?:crash report has been saved to|crash report saved to):?\s*(?:#@!@#\s*)?(.*?crash-reports[\\/](crash-[\w.-]+\.txt))/i

export interface DiagnosisResult {
  causes: Diagnosis[]
  crashReport?: string
}

export function diagnose(lines: string[]): DiagnosisResult {
  // SabaKan 自身が書いた行は見ない
  const log = lines.filter((l) => !l.startsWith('[SabaKan]') && !l.startsWith('> '))
  const found = new Map<DiagnosisCode, Diagnosis>()
  for (const rule of RULES) {
    for (const line of log) {
      const m = rule.test.exec(line)
      if (!m) continue
      const diagnosis: Diagnosis = {
        code: rule.code,
        detail: rule.detail?.(m) || undefined,
        line: line.trim().slice(0, LINE_MAX)
      }
      const first = found.get(rule.code)
      // 同じ原因の行が何行もあるときは、最初の行か、Mod の ID などが読み取れた最初の行を使う
      if (!first) found.set(rule.code, diagnosis)
      else if (!first.detail && diagnosis.detail) found.set(rule.code, diagnosis)
      if (diagnosis.detail || !rule.detail) break
    }
  }

  let crashReport: string | undefined
  for (const line of log) {
    const m = CRASH_REPORT.exec(line)
    if (m) crashReport = m[2]
  }

  const causes = [...found.values()].slice(0, MAX_CAUSES)
  if (causes.length === 0) {
    // 原因がわからないときは、最後のほうのエラーらしい行を手がかりとして見せる
    const hint = log
      .slice(-150)
      .find((l) => /\/(ERROR|FATAL)\]|Exception|Error:/.test(l) && !/^\s+at /.test(l))
    causes.push({ code: 'unknown', line: hint?.trim().slice(0, LINE_MAX) })
  }
  return { causes, crashReport }
}
