import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

// CSV crosses the boundary as bytes now, so the fixtures below are authored as text and encoded.
const csvBytes = (value: string): string => Buffer.from(value, 'utf8').toString('base64')

import { ApplicationCommandError } from '../../../shared/application-command-contract'
import { SCHEMA_NOTEBOOK_TABLE_MISSING_CODE } from '../../../shared/schema-notebook'

import { installMachineApproval } from '../../phi/gate'
import type { PythonCommand } from '../python-command'
import { createPatientDataTagStore } from './patient-data-tag'
import { redactPatientPhi } from './patient-phi'
import { PATIENT_ROW_BLOCK_MESSAGE } from './patient-row-output'
import { PHI_OUTPUT_BLOCK_MESSAGE } from './notebook-phi-release'
import { gateNotebookOutputs, installNotebookModelTextReleaser } from './release-model-text'
import { suppressSmallAggregateText } from './small-cell'
import { MENTOR_PACK_MODE_LINE } from '../../../shared/deliverable-pack-policy'
import { createSchemaNotebookService, type SchemaNotebookService } from './service'
import { buildXlsx } from './xlsx-table'

const python: PythonCommand = { command: 'python3', baseArgs: [] }

const csv = [
  'age,sex,note,visit',
  '17,男性,SECRET-9918,1982-04-03',
  '99991,女性,患者氏名：山田太郎,1982-04-03',
  '17,男性,lab-only,1982-04-04',
  '40,男性,follow-up,1982-04-05',
  '41,女性,follow-up,1982-04-06'
].join('\n')

const realCells = [
  '17',
  '99991',
  '男性',
  '女性',
  'SECRET-9918',
  '患者氏名：山田太郎',
  '1982-04-03',
  '1982-04-04',
  'lab-only'
]

const serviceAt = (
  root: string,
  extras: Parameters<typeof createSchemaNotebookService>[0] = {
    directory: root,
    approvalLogPath: join(root, 'missing-approval.jsonl')
  }
): SchemaNotebookService => createSchemaNotebookService(extras)

afterEach(() => {
  installNotebookModelTextReleaser(null)
  installMachineApproval(null)
})

describe('schema-only notebook', () => {
  it('does not load a patient table into a mentor discussion pack', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-mentor-'))
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'missing-approval.jsonl'),
      readAgentContext: async () => `Research design only.\n${MENTOR_PACK_MODE_LINE}`
    })
    const blocked = await service.importTable({
      projectId: 'mentor-study',
      filename: 'patients.csv',
      csvBase64: csvBytes('age\n40\n41\n')
    })
    expect(blocked.ok).toBe(false)
    if (blocked.ok) return
    expect(blocked.message).toBe('This pack does not load patient data.')
    expect(blocked.spans).toEqual([])
  })

  it('sends synthetic samples that contain no real cell values', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-'))
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes(csv),
      patientData: true
    })
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    const samples = imported.context.syntheticSampleRows.flat()
    expect(samples.length).toBeGreaterThan(0)
    for (const value of samples) expect(realCells).not.toContain(value)
    const payload = JSON.stringify(imported.context)
    for (const value of ['SECRET-9918', '山田太郎', '男性', '女性', '99991', '1982-04-03']) {
      expect(payload).not.toContain(value)
    }
    expect(imported.context.categoricalValues).toBeUndefined()
    expect(imported.context.columns.map((column) => column.name)).toEqual([
      'age',
      'sex',
      'note',
      'visit'
    ])
    expect(imported.context.rowCount).toBe(5)
    expect(imported.context.mode).toBe('schema-only')
  })

  it('keeps categorical values local until the user opts in, and logs that opt-in', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-opt-'))
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true,
      now: () => new Date('2026-10-14T00:00:00.000Z')
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes(csv)
    })
    if (!imported.ok) throw new Error('import failed')
    expect(imported.context.categoricalValues).toBeUndefined()
    const opted = await service.optInCategorical({
      projectId: 'study-1',
      tableId: imported.context.tableId,
      column: 'sex',
      actor: 'researcher'
    })
    expect(opted.categoricalValues?.sex).toEqual(['男性', '女性'])
    expect(JSON.stringify(opted.syntheticSampleRows)).not.toContain('男性')
    const log = readFileSync(join(root, 'categorical-opt-in.jsonl'), 'utf8')
    expect(log).toContain('"column":"sex"')
    expect(log).toContain('"actor":"researcher"')
    expect(log).toContain('study-1')
  })

  it('marks released patient text as pseudonymized', () => {
    const released = redactPatientPhi('患者氏名：山田太郎')
    expect(released).toBe('患者氏名：[仮名化済み]')
    expect(released).not.toContain('匿名化')
    expect(released).not.toContain('山田太郎')
  })

  it('suppresses aggregate cells with n<10 and gates every model-bound channel', async () => {
    const seen: string[] = []
    installNotebookModelTextReleaser(async (text) => {
      seen.push(text)
      return text.replaceAll('山田太郎', '[非公開]')
    })
    const gated = await gateNotebookOutputs(
      {
        error: 'ValueError: n=2 while reading 山田太郎',
        stdout: 'n=4',
        head: '山田太郎\nage\n72',
        table: 'group,n\nA,4\nB,20'
      },
      'study-1'
    )
    expect(seen).toEqual([
      'ValueError: n=2 while reading 山田太郎',
      'n=4',
      '山田太郎\nage\n72',
      'group,n\nA,4\nB,20'
    ])
    expect(gated.error).toContain('n=<10')
    expect(gated.error).not.toContain('山田太郎')
    expect(gated.stdout).toBe('n=<10')
    expect(gated.head).not.toContain('山田太郎')
    expect(gated.table).toContain('A,<10')
    expect(gated.table).toContain('B,20')
    expect(
      suppressSmallAggregateText('| group | 件数 |\n| --- | --- |\n| A | 3 |\n| B | 15 |')
    ).toContain('| A | <10 |')

    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-run-'))
    seen.length = 0
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true,
      resolvePython: async () => python,
      run: async (_command, scriptPath, cwd) => {
        const localCsv = readFileSync(join(cwd, 'table.csv'), 'utf8')
        expect(localCsv).toContain('SECRET-9918')
        expect(scriptPath.endsWith('analysis.py')).toBe(true)
        return {
          stdout: 'group,n\nA,4\nB,20',
          stderr: 'ValueError: n=2',
          code: 1
        }
      }
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes(csv)
    })
    if (!imported.ok) throw new Error('import failed')
    const executed = await service.execute({
      projectId: 'study-1',
      tableId: imported.context.tableId,
      language: 'python',
      code: 'df.head()\nprint(df)'
    })
    expect(executed.local.stderr).toContain('n=2')
    expect(executed.local.stdout).toContain('A,4')
    expect(executed.local.stdout).not.toContain('<10')
    expect(executed.local.stderr).not.toContain('<10')
    expect(executed.forModel.error).toContain('n=<10')
    expect(executed.forModel.stdout).toContain('A,<10')
    expect(executed.forModel.head).toContain('A,<10')
    expect(executed.forModel.table).toContain('B,20')
    expect(JSON.stringify(executed.forModel)).not.toContain('SECRET-9918')
    expect(seen).toContain('ValueError: n=2')
    expect(seen.filter((text) => text.includes('group,n'))).toHaveLength(3)
  })

  it('tags a project permanently once patient data is imported', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-tag-'))
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true,
      now: () => new Date('2026-10-14T01:00:00.000Z')
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes('group,value\nA,10\nB,12'),
      patientData: true
    })
    expect(imported.ok && imported.tagged).toBe(true)
    const tags = createPatientDataTagStore(join(root, 'patient-data-tags.jsonl'))
    expect(tags.has('study-1')).toBe(true)
    expect(() => tags.untag('study-1')).toThrow(/cannot be removed/)
    expect(tags.has('study-1')).toBe(true)
    const clean = await service.importTable({
      projectId: 'study-2',
      filename: 'public.csv',
      csvBase64: csvBytes('group,value\nA,10\nB,12'),
      patientData: false
    })
    expect(clean.ok && clean.containsPatientData).toBe(false)
    expect(tags.has('study-2')).toBe(false)
    expect(service.patientDataTags().map((tag) => tag.projectId)).toEqual(['study-1'])
  })

  it('withholds direct-identifier column names and samples after scanning headers and values', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-id-'))
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes(
        [
          '研究用ID,カルテ番号,氏名,生年月日,住所,電話番号,マイナンバー,保険者番号,在院日数,連絡先,note',
          'S-1,A12345,山田太郎,1980-01-02,東京都港区,090-1111-2222,123456789012,12345678,12,090-9999-8888,経過は安定'
        ].join('\n')
      ),
      patientData: true
    })
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.context.columns.map((column) => column.name)).toEqual([
      '研究用ID',
      '在院日数',
      'note'
    ])
    expect(imported.context.syntheticSampleRows.every((row) => row.length === 3)).toBe(true)
    const payload = JSON.stringify(imported.context)
    for (const hidden of [
      'カルテ番号',
      '氏名',
      '生年月日',
      '住所',
      '電話番号',
      'マイナンバー',
      '保険者番号',
      '連絡先',
      '山田太郎',
      'A12345',
      '090-1111-2222'
    ]) {
      expect(payload).not.toContain(hidden)
    }
    expect(imported.identifierWarnings.map((warning) => warning.column)).toEqual([
      'カルテ番号',
      '氏名',
      '生年月日',
      '住所',
      '電話番号',
      'マイナンバー',
      '保険者番号',
      '連絡先'
    ])
    expect(
      imported.identifierWarnings.every(
        (warning) =>
          warning.message ===
          'この列は AI には送信されません。院外にデータを渡す前に、この列を削除してください。'
      )
    ).toBe(true)
    await expect(
      service.optInCategorical({
        projectId: 'study-1',
        tableId: imported.context.tableId,
        column: '氏名'
      })
    ).rejects.toThrow(/not sent to the model/)
  })

  it('blocks a CP932 file whose decoded headers and row carry patient data', async () => {
    // The gate must read the decoded text, not the bytes: if CP932 had been decoded as UTF-8, every
    // Japanese header would be U+FFFD and the scans would find nothing to block.
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-block-cp932-'))
    writeFileSync(
      join(root, 'machine-approval.jsonl'),
      `${JSON.stringify({ at: '2026-10-14T00:00:00.000Z', approved: false, approvalNumber: null })}\n`
    )
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'machine-approval.jsonl')
    })
    const cp932Header = [
      0x8a,
      0xb3,
      0x8e,
      0xd2,
      0x8e,
      0x81,
      0x96,
      0xbc,
      0x2c, // 患者氏名,
      0x8a,
      0xb3,
      0x8e,
      0xd2,
      0x49,
      0x44,
      0x2c, // 患者ID,
      0x90,
      0xb6,
      0x94,
      0x4e,
      0x8c,
      0x8e,
      0x93,
      0xfa,
      0x2c, // 生年月日,
      0x94,
      0x4e,
      0x97,
      0xee,
      0x0a // 年齢\n
    ]
    const cp932Row = [
      0x8a,
      0xb3,
      0x8e,
      0xd2,
      0x8e,
      0x81,
      0x96,
      0xbc,
      0x3a,
      0x8e,
      0x52,
      0x93,
      0x63,
      0x2c, // 患者氏名:山田,
      0x31,
      0x32,
      0x33,
      0x34,
      0x2c, // 1234,
      0x31,
      0x39,
      0x36,
      0x30,
      0x2d,
      0x30,
      0x31,
      0x2d,
      0x30,
      0x32,
      0x2c, // 1960-01-02,
      0x36,
      0x35,
      0x0a // 65\n
    ]
    const blocked = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: Buffer.from([...cp932Header, ...cp932Row]).toString('base64')
    })

    expect(blocked.ok).toBe(false)
    if (blocked.ok) return
    expect(blocked.blocked).toBe(true)
    expect(blocked.message).toContain('病院の承認')
    expect(blocked.spans.map((span) => span.category)).toEqual(['PERSON_NAME'])
    expect(createPatientDataTagStore(join(root, 'patient-data-tags.jsonl')).has('study-1')).toBe(
      false
    )
  })

  it('blocks PHI import on a machine that is not hospital-approved and reports spans', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-block-'))
    writeFileSync(
      join(root, 'machine-approval.jsonl'),
      `${JSON.stringify({ at: '2026-10-14T00:00:00.000Z', approved: false, approvalNumber: null })}\n`
    )
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'machine-approval.jsonl')
    })
    const blocked = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes('note,mail\n患者氏名：山田太郎,a@example.jp\nカルテ番号：A1234,none')
    })
    expect(blocked.ok).toBe(false)
    if (blocked.ok) return
    expect(blocked.blocked).toBe(true)
    expect(blocked.message).toContain('病院の承認')
    expect(blocked.spans.map((span) => span.category).sort()).toEqual([
      'EMAIL',
      'KARTE_NO',
      'PERSON_NAME'
    ])
    // #161: the refusal names the category and offsets, and the matched values stay in the main
    // process. Neither the message nor the returned spans may carry the patient text.
    expect(blocked.message).toContain('PERSON_NAME')
    expect(blocked.message).not.toContain('山田太郎')
    expect(blocked.message).not.toContain('a@example.jp')
    for (const span of blocked.spans) expect(span.text).toBe('')
    expect(createPatientDataTagStore(join(root, 'patient-data-tags.jsonl')).has('study-1')).toBe(
      false
    )

    writeFileSync(
      join(root, 'machine-approval.jsonl'),
      `${JSON.stringify({ at: '2026-10-14T00:00:00.000Z', approved: false, approvalNumber: null })}\n` +
        `${JSON.stringify({ at: '2026-10-14T01:00:00.000Z', approved: true, approvalNumber: 'H-14' })}\n`
    )
    const workbook = Buffer.from(
      buildXlsx([
        {
          name: '収集',
          rows: [
            ['age', 'note'],
            ['40', 'none']
          ]
        }
      ])
    ).toString('base64')
    const allowed = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.xlsx',
      xlsxBase64: workbook,
      patientData: true
    })
    expect(allowed.ok).toBe(true)
    if (!allowed.ok) return
    expect(allowed.context.columns.map((column) => column.name)).toEqual(['age', 'note'])
    expect(allowed.tagged).toBe(true)
  })

  it('blocks .head()-like patient rows before they are returned to the model', async () => {
    const seen: string[] = []
    installNotebookModelTextReleaser(async (text) => {
      seen.push(text)
      return text
    })
    const stdout = [
      '   age sex note',
      '0   17 男性 SECRET-9918',
      '1   40 女性 患者氏名：山田太郎'
    ].join('\n')
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-head-'))
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true,
      resolvePython: async () => python,
      run: async () => ({ stdout, stderr: '', code: 0 })
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes(csv)
    })
    if (!imported.ok) throw new Error('import failed')
    const executed = await service.execute({
      projectId: 'study-1',
      tableId: imported.context.tableId,
      language: 'python',
      code: 'print(df.head())'
    })
    expect(executed.local.stdout).toContain('SECRET-9918')
    expect(executed.local.stdout).toContain('山田太郎')
    expect(executed.forModel.stdout).toBe(PATIENT_ROW_BLOCK_MESSAGE)
    expect(executed.forModel.head).toBe(PATIENT_ROW_BLOCK_MESSAGE)
    expect(JSON.stringify(executed.forModel)).not.toContain('SECRET-9918')
    expect(JSON.stringify(executed.forModel)).not.toContain('山田太郎')
    expect(executed.forModel.stdout).toContain('.head()')
    expect(seen).toEqual([])
  })

  it('keeps a clean aggregate summary visible for a patient-flagged table', async () => {
    const stdout = [
      'count    240.000000',
      'mean      62.400000',
      'std       11.200000',
      'min       22.000000',
      '25%       54.000000',
      '50%       62.000000',
      '75%       71.000000',
      'max       89.000000',
      'Name: age, dtype: float64'
    ].join('\n')
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-aggregate-'))
    let runCount = 0
    const head = [
      '   patient_id age cohort',
      '0         S001  62      A',
      '1         S002  71      B'
    ].join('\n')
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true,
      resolvePython: async () => python,
      run: async () => ({ stdout: runCount++ === 0 ? stdout : head, stderr: '', code: 0 })
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'cohort.csv',
      csvBase64: csvBytes('patient_id,age,cohort\nS001,62,A\nS002,71,B\n'),
      patientData: true
    })
    if (!imported.ok) throw new Error('import failed')
    const executed = await service.execute({
      projectId: 'study-1',
      tableId: imported.context.tableId,
      language: 'python',
      code: 'print(df.age.describe())'
    })
    expect(executed.local.stdout).toBe(stdout)
    expect(executed.forModel.stdout).toContain('mean')
    expect(executed.forModel.stdout).not.toBe(PATIENT_ROW_BLOCK_MESSAGE)
    expect(executed.forModel.stdout).not.toBe(PHI_OUTPUT_BLOCK_MESSAGE)
    const blocked = await service.execute({
      projectId: 'study-1',
      tableId: imported.context.tableId,
      language: 'python',
      code: 'print(df.head())'
    })
    expect(blocked.local.stdout).toBe(head)
    expect(blocked.forModel.stdout).toBe(PATIENT_ROW_BLOCK_MESSAGE)
    expect(JSON.stringify(blocked.forModel)).not.toContain('S001')
  })

  it('refuses free-text opt-in and sends only the 12 most frequent categorical values', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-card-'))
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true
    })
    const lines = ['diagnosis,note']
    for (let index = 1; index <= 15; index += 1) {
      const label = `dx${String(index).padStart(2, '0')}`
      const repeats = 20 - index
      for (let copy = 0; copy < repeats; copy += 1) {
        lines.push(
          `${label},経過は安定していますが、本日の所見を自由記述として残します。次回確認。`
        )
      }
    }
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes(lines.join('\n'))
    })
    if (!imported.ok) throw new Error('import failed')
    expect(imported.context.columns.find((column) => column.name === 'note')?.dtype).toBe('text')
    expect(imported.context.columns.find((column) => column.name === 'diagnosis')?.dtype).toBe(
      'categorical'
    )
    await expect(
      service.optInCategorical({
        projectId: 'study-1',
        tableId: imported.context.tableId,
        column: 'note'
      })
    ).rejects.toThrow(/自由記述/)
    const opted = await service.optInCategorical({
      projectId: 'study-1',
      tableId: imported.context.tableId,
      column: 'diagnosis',
      actor: 'researcher'
    })
    const sent = opted.categoricalValues?.diagnosis ?? []
    expect(sent.slice(0, 12)).toEqual(
      Array.from({ length: 12 }, (_item, index) => `dx${String(index + 1).padStart(2, '0')}`)
    )
    expect(sent).toContain('他 3 種類は省略')
    expect(sent).not.toContain('dx13')
    expect(sent).not.toContain('dx15')
    expect(JSON.stringify(opted)).not.toContain('自由記述として')
  })

  it('applies the PHI gate to aggregate output and to opted-in categorical values', async () => {
    installMachineApproval(() => true)
    const gated = await gateNotebookOutputs(
      { stdout: 'n=4\n連絡は山田太郎さんです。mean=12.5', table: 'sex,n\n男性,20\n女性,30' },
      'study-1'
    )
    expect(gated.stdout).not.toContain('山田太郎')
    expect(gated.stdout).toContain('mean=12.5')
    expect(gated.stdout).toContain('n=<10')
    expect(gated.stdout).toMatch(/\[患者\d+\]/)
    expect(gated.table).toBe('sex,n\n男性,20\n女性,30')

    installMachineApproval(null)
    const refused = await gateNotebookOutputs(
      { stdout: 'n=20\n連絡は山田太郎さんです。' },
      'study-1'
    )
    expect(refused.stdout).toBe(PHI_OUTPUT_BLOCK_MESSAGE)
    expect(refused.stdout).not.toContain('山田太郎')

    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-phi-opt-'))
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'wards.csv',
      csvBase64: csvBytes(
        [
          'label,n',
          '山田太郎さん,1',
          '山田太郎さん,1',
          '山田太郎さん,1',
          '東病棟,1',
          '東病棟,1',
          '東病棟,1',
          '西病棟,1',
          '西病棟,1',
          '西病棟,1'
        ].join('\n')
      )
    })
    if (!imported.ok) throw new Error('import failed')
    expect(imported.context.columns.find((column) => column.name === 'label')?.dtype).toBe(
      'categorical'
    )
    installMachineApproval(() => true)
    const opted = await service.optInCategorical({
      projectId: 'study-1',
      tableId: imported.context.tableId,
      column: 'label'
    })
    const values = opted.categoricalValues?.label ?? []
    expect(values.join('\n')).not.toContain('山田太郎')
    expect(values).toContain('東病棟')
    expect(values).toContain('西病棟')
    expect(values.join('\n')).toMatch(/\[患者\d+\]/)
  })

  const importedTable = async (
    root: string
  ): Promise<{ service: SchemaNotebookService; tableId: string }> => {
    const service = serviceAt(root, {
      directory: root,
      approvalLogPath: join(root, 'approved.jsonl'),
      machineApproved: () => true
    })
    const imported = await service.importTable({
      projectId: 'study-1',
      filename: 'patients.csv',
      csvBase64: csvBytes(csv),
      patientData: true
    })
    if (!imported.ok) throw new Error('import failed')
    return { service, tableId: imported.context.tableId }
  }

  it('reports a stable code when the imported csv file is missing', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-missing-csv-'))
    const { service, tableId } = await importedTable(root)
    rmSync(join(root, 'tables', `${tableId}.csv`))

    for (const failure of [
      await service.modelContext('study-1', tableId).catch((error: unknown) => error),
      await service
        .execute({ projectId: 'study-1', tableId, language: 'python', code: 'print(1)' })
        .catch((error: unknown) => error)
    ]) {
      expect(failure).toBeInstanceOf(ApplicationCommandError)
      expect((failure as ApplicationCommandError).code).toBe(SCHEMA_NOTEBOOK_TABLE_MISSING_CODE)
      // The path and the Node error must never travel with the failure the panel renders.
      expect((failure as Error).message).not.toContain('ENOENT')
      expect((failure as Error).message).not.toContain(root)
    }
  })

  it('reports the same code when the stored metadata file is missing', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-missing-json-'))
    const { service, tableId } = await importedTable(root)
    rmSync(join(root, 'tables', `${tableId}.json`))

    await expect(service.modelContext('study-1', tableId)).rejects.toMatchObject({
      code: SCHEMA_NOTEBOOK_TABLE_MISSING_CODE
    })
    await expect(
      service.execute({ projectId: 'study-1', tableId, language: 'python', code: 'print(1)' })
    ).rejects.toMatchObject({ code: SCHEMA_NOTEBOOK_TABLE_MISSING_CODE })
  })

  it('reports the same code when the stored csv path is not a readable file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'schema-notebook-unreadable-csv-'))
    const { service, tableId } = await importedTable(root)
    const csvPath = join(root, 'tables', `${tableId}.csv`)
    // A directory passes a plain existence check and only fails when it is read (EISDIR on POSIX,
    // EPERM/EACCES on some Windows paths); the panel must still see the stable code, never the errno.
    rmSync(csvPath)
    mkdirSync(csvPath)

    for (const failure of [
      await service.modelContext('study-1', tableId).catch((error: unknown) => error),
      await service
        .execute({ projectId: 'study-1', tableId, language: 'python', code: 'print(1)' })
        .catch((error: unknown) => error)
    ]) {
      expect((failure as ApplicationCommandError).code).toBe(SCHEMA_NOTEBOOK_TABLE_MISSING_CODE)
      expect((failure as Error).message).not.toContain('EISDIR')
      expect((failure as Error).message).not.toContain('EACCES')
      expect((failure as Error).message).not.toContain(root)
    }
  })
})
