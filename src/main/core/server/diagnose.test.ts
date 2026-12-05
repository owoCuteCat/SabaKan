import { describe, expect, it } from 'vitest'
import { diagnose } from './diagnose'

const codes = (lines: string[]): string[] => diagnose(lines).causes.map((c) => c.code)

describe('diagnose', () => {
  it('ポートが使われている', () => {
    expect(
      codes([
        '[12:00:00] [Server thread/WARN]: **** FAILED TO BIND TO PORT!',
        '[12:00:00] [Server thread/WARN]: The exception was: java.net.BindException: Address already in use: bind'
      ])
    ).toEqual(['portInUse'])
  })

  it('PC のメモリが足りない（Java が起動できない）', () => {
    expect(
      codes([
        'Error occurred during initialization of VM',
        'Could not reserve enough space for 16777216KB object heap'
      ])
    ).toEqual(['memoryTooLarge'])
  })

  it('サーバーのメモリが足りなくなった', () => {
    const [cause] = diagnose(['java.lang.OutOfMemoryError: Java heap space']).causes
    expect(cause).toMatchObject({ code: 'outOfMemory', detail: 'Java heap space' })
  })

  it('Java が古い（必要なバージョンを読み取る）', () => {
    const [cause] = diagnose([
      'Exception in thread "main" java.lang.UnsupportedClassVersionError: net/minecraft/server/Main has been compiled by a more recent version of the Java Runtime (class file version 65.0), this version of the Java Runtime only recognizes class file versions up to 61.0'
    ]).causes
    expect(cause).toMatchObject({ code: 'javaVersion', detail: '21' })
  })

  it('クライアント専用の Mod（Forge / NeoForge）', () => {
    expect(
      codes([
        '[main/ERROR]: Attempted to load class net/minecraft/client/gui/screens/Screen for invalid dist DEDICATED_SERVER'
      ])
    ).toEqual(['modClientOnly'])
  })

  it('クライアント専用の Mod（Fabric）', () => {
    expect(
      codes([
        'java.lang.RuntimeException: Cannot load class net.minecraft.class_310 in environment type SERVER'
      ])
    ).toEqual(['modClientOnly'])
  })

  it('前提 Mod が足りない（Fabric）と、足りない Mod の ID', () => {
    const [cause] = diagnose([
      'net.fabricmc.loader.impl.FormattedException: Some of your mods are incompatible with the game or each other!',
      "\t - Mod 'Mod Menu' (modmenu) 7.2.2 requires any version of fabric-api, which is missing!"
    ]).causes
    expect(cause.code).toBe('modMissingDependency')
  })

  it('前提 Mod が足りない（Fabric の文が日本語に翻訳されていても ID を読む）', () => {
    const [cause] = diagnose([
      '[22:40:57] [main/WARN]: Mod resolution failed',
      '[22:40:57] [main/INFO]: Immediate reason: [HARD_DEP_NO_CANDIDATE sabakantest 1.0.0 {depends fabric-api @ [*]}, ROOT_FORCELOAD_SINGLE sabakantest 1.0.0]',
      "\t - Mod 'SabaKan Test' (sabakantest) 1.0.0 は いずれかのバージョン の fabric-api を必要としますが、そのModがありません!"
    ]).causes
    expect(cause.code).toBe('modMissingDependency')
    expect(cause.detail).toBe('fabric-api')
    expect(cause.line).toContain('HARD_DEP_NO_CANDIDATE')
  })

  it('Fabric API の古い ID「fabric」は fabric-api として出す', () => {
    const [cause] = diagnose([
      '[23:32:43] [main/INFO]: Immediate reason: [HARD_DEP_NO_CANDIDATE chunky 1.4.23 {depends fabric @ [*]}, ROOT_FORCELOAD_SINGLE chunky 1.4.23]'
    ]).causes
    expect(cause).toMatchObject({ code: 'modMissingDependency', detail: 'fabric-api' })
  })

  it('前提 Mod が足りない（Forge）', () => {
    const [cause] = diagnose([
      '[main/ERROR]: Missing or unsupported mandatory dependencies:',
      "\tMod ID: 'geckolib', Requested by: 'coolmobs', Expected range: '[4.2,)', Actual version: '[MISSING]'"
    ]).causes
    expect(cause).toMatchObject({ code: 'modMissingDependency', detail: 'geckolib' })
  })

  it('同じ Mod が2つ', () => {
    expect(codes(['Found duplicate mods:'])).toEqual(['modDuplicate'])
  })

  it('Mixin の失敗と、関係する Mod', () => {
    const [cause] = diagnose([
      'org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: Mixin apply for mod coolmod failed coolmod.mixins.json:FooMixin'
    ]).causes
    expect(cause).toMatchObject({ code: 'modConflict', detail: 'coolmod' })
  })

  it('ワールドが使われている', () => {
    expect(
      codes(['net.minecraft.util.DirectoryLock$LockException: /world/session.lock: already locked'])
    ).toEqual(['worldLocked'])
  })

  it('EULA', () => {
    expect(
      codes(['[main/INFO]: You need to agree to the EULA in order to run the server.'])
    ).toEqual(['eula'])
  })

  it('原因がわからないときは、エラーらしい行を手がかりにする', () => {
    const { causes } = diagnose([
      '[12:00:00] [main/INFO]: Starting',
      '[12:00:01] [Server thread/ERROR]: Encountered an unexpected exception',
      '\tat net.minecraft.Foo.bar(Foo.java:1)',
      '[SabaKan] exit code 1'
    ])
    expect(causes).toEqual([
      {
        code: 'unknown',
        line: '[12:00:01] [Server thread/ERROR]: Encountered an unexpected exception'
      }
    ])
  })

  it('クラッシュレポートのファイル名を拾う', () => {
    expect(
      diagnose([
        '[Server thread/ERROR]: This crash report has been saved to: C:\\SabaKan\\servers\\a\\.\\crash-reports\\crash-2026-12-05_12.00.00-server.txt'
      ]).crashReport
    ).toBe('crash-2026-12-05_12.00.00-server.txt')
    expect(
      diagnose(['#@!@# Game crashed! Crash report saved to: #@!@# ./crash-reports/crash-x-fml.txt'])
        .crashReport
    ).toBe('crash-x-fml.txt')
    expect(diagnose(['saved to ../../evil.txt']).crashReport).toBeUndefined()
  })

  it('SabaKan が書いた行や送ったコマンドには反応しない', () => {
    expect(codes(['> say Address already in use', '[SabaKan] exit code 1'])).toEqual(['unknown'])
  })
})
