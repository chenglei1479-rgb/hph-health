import { describe, expect, it } from 'vitest'

import { detectPhi, insideUuidIdentifier, isPatientMyNumber } from './detect'

// The whole-string name fallback previously treated any short Japanese string (and long capitalized
// English prose without digits) as PERSON_NAME, which blocked greetings and tool descriptions.
describe('whole-string name guess', () => {
  it.each([
    ['こんにちは', false],
    ['ありがとうございます', false],
    ['MCP server name. Omit to list resources from every configured server.', false],
    ['山田 太郎', true],
    ['ヤマダ タロウ', true],
    ['Smith, John', true],
    ['患者：山田 太郎', true]
  ])('classifies %s as name guess: %s', (text, expected) => {
    const names = detectPhi(text).filter((span) => span.category === 'PERSON_NAME')
    expect(names.length > 0).toBe(expected)
  })
})

const namesOf = (text: string): string[] =>
  detectPhi(text)
    .filter((span) => span.category === 'PERSON_NAME')
    .map((span) => span.text)

// #170: a group statistic is not a patient age. The rule id is the only signal the gate ever sees, so
// the shape has to be recorded there; the gate and deidentify then treat exactly these ids differently.
describe('aggregate ages carry their own rule id', () => {
  const dateRules = (text: string): Array<string | undefined> =>
    detectPhi(text)
      .filter((span) => span.category === 'DATE')
      .map((span) => span.rule)

  it('records a mean age', () => {
    expect(dateRules('非欠測の平均年齢65歳')).toEqual(['age-aggregate-mean'])
    expect(dateRules('平均年齢は65歳')).toEqual(['age-aggregate-mean'])
  })

  it('records a per-N-years rate denominator', () => {
    expect(dateRules('年齢10歳当たりOR 1.98')).toEqual(['age-ratio-per-years'])
    expect(dateRules('10歳当たりの有病率は1.2%')).toEqual(['age-ratio-per-years'])
  })

  it('records both shapes in one summary', () => {
    expect(dateRules('平均年齢は65歳、年齢10歳当たりOR 1.98')).toEqual([
      'age-aggregate-mean',
      'age-ratio-per-years'
    ])
  })

  // An age that names a person or a cohort member keeps the plain rule and keeps blocking.
  it.each([
    '患者は65歳で糖尿病の既往がある。',
    '65歳、男性。',
    '65歳以上',
    '10歳代',
    '満65歳',
    '年齢65歳'
  ])('keeps a person age on age-sai: %s', (text) => {
    expect(dateRules(text)).toEqual(['age-sai'])
  })
})

// Separators that must never split a name, and the markers that must not be masked at all.
describe('unlabeled names in a short record', () => {
  it.each([
    ['ジョン・スミス', 'U+30FB is a name character, not a cell separator'],
    ['山田・佐藤', 'two surnames joined by U+30FB stay one span'],
    ['山田-太郎', 'a hyphenated name is not split'],
    ['山田　太郎', 'a full-width space separates the two parts, it does not split the cell']
  ])('keeps %s in one span (%s)', (text) => {
    expect(namesOf(text)).toEqual([text])
  })

  it('does not mask the field label of a value it masks', () => {
    expect(namesOf('患者氏名：山田 太郎')).toEqual(['山田 太郎'])
    // A variable dictionary whose column is itself named 氏名 must keep that column name.
    expect(namesOf('氏名\t患者データの有無\tbinary\t0=no; 1=yes')).toEqual([])
    expect(namesOf('カルテ番号：123456')).toEqual([])
  })

  it('releases a cell whose every parenthesised slot is a unit', () => {
    for (const text of [
      '年齢（歳）',
      '投与量（mg）',
      '収縮期血圧（mmHg）',
      '同意取得日（yyyy/mm/dd）'
    ]) {
      expect(namesOf(text)).toEqual([])
    }
  })

  // A value slot protects the slot, not the rest of the cell: the part outside the parentheses is
  // judged like any other segment. This is the failure mode that a whole-cell skip would open.
  it('judges the part of a cell that sits outside a value slot', () => {
    expect(namesOf('John Smith (MD)')).toEqual(['John Smith'])
    expect(namesOf('山田 (37)')).toEqual(['山田'])
    // 連絡先 is a reviewed field name, so the label survives while the number is masked.
    expect(namesOf('連絡先（03-1234-5678）')).toEqual([])
  })

  // The 80-character limit is a known miss, not a rule of the product: it is pinned as a fixture
  // record (`known-long-name-unmasked`) and owned by the ticket that extends the window, so the gap
  // is measured by the dev set instead of asserted as intended behaviour here.
  it('keeps a name on its own line inside a longer text', () => {
    expect(namesOf('山田太郎\n65歳')).toEqual(['山田太郎'])
  })
})

// #244: a 66-character CJK field of ordinary prose was cut into three consecutive "person names" by
// `guess-segment`, and the screenshot sentence was held as one name by `guess-whole`. A name part is
// short; a clause is not. Reviewed names run from five to eight kanji without a space (西園寺公望,
// 武者小路実篤, 勅使河原剛太朗, 長谷川太郎左衛門), so the bound is eight; the shortest false shape in
// the incident was nine characters (暂时不需要任何信息).
describe('CJK prose is not a name (#244)', () => {
  it.each([
    ['暂时不需要任何信息 仅仅需要看下这个课题的创新性', 'one clause pair with a space'],
    ['暂时不需要任何信息，仅仅需要看下这个课题的创新性', 'two clauses split by a comma'],
    ['暂时不需要任何信息', 'one nine-character clause'],
    ['我想研究一下支气管扩张症患者出院后使用LABA的成本效果分析', 'a research topic']
  ])('releases %s (%s)', (text) => {
    expect(namesOf(text)).toEqual([])
  })

  // Recall floor: the bound must not touch a single reviewed name, including the script mixes that
  // are the reason the shape is not kanji-only. These are the fixture names that sit at the edge.
  it.each([
    '山田 太郎',
    '山田太郎',
    '椎名凛太郎',
    '西園寺公望',
    '武者小路実篤',
    '勅使河原剛太朗',
    '長谷川太郎左衛門',
    '小鳥遊 ゆかり',
    '宮ノ崎ハル',
    'ブリュンヒルデ',
    'タカサゴヤ・タクミ',
    'John Smith',
    'Smith, John'
  ])('still masks the reviewed name %s', (text) => {
    expect(namesOf(text)).toContain(text)
  })
})

// #244: the beta.23 build blocked the agent's own plan line as a person name. The field was 78 characters and
// the span was offset 41 / length 6: 明确研究问题. It is a verb-object clause, not a name, and it
// carries no particle — so a particle veto alone cannot reject it. What it does carry is a research
// noun at its end; a personal name does not end in 问题/数据/计划/流程.
describe('a verb-object clause is not a name (#244)', () => {
  const plan =
    '我将使用 biomedical-discovery 技能整理第一阶段研究计划草稿，明确研究问题、所需证据与数据及待确认事项；本阶段不开展外部检索或数据分析。'

  it('releases the agent plan line #244 reported', () => {
    expect(plan).toHaveLength(78)
    const names = detectPhi(plan).filter((span) => span.category === 'PERSON_NAME')
    expect(names.map((span) => [span.start, span.end, span.text])).toEqual([])
  })

  it.each(['明确研究问题', '所需证据', '研究计划草稿', '这个课题的创新性', '继续', '挨拶'])(
    'releases the clause %s',
    (text) => {
      expect(namesOf(text)).toEqual([])
    }
  )

  // The veto must not cost a reviewed name, including one that contains 和 (a name character).
  it.each(['山田 太郎', '椎名凛太郎', '勅使河原剛太朗', '長谷川太郎左衛門', '鈴森 和子'])(
    'still masks the reviewed name %s',
    (text) => {
      expect(namesOf(text)).toContain(text)
    }
  )
})

// #244: the two plan lines from the 2026-11-11 05:45 and 05:48 blocks, recovered from the stored
// sessions by the digest the block log recorded (c3717de5 for 66 characters, bc3a12f1 for 72). Both
// are assistant messages — the agent wrote them — and both were cut into "person names" on the way
// back out. The 66-character line is the field this ticket had been missing since beta.23.
describe('assistant plan lines recovered from the block digests (#244)', () => {
  it('releases the 66-character literature-review plan', () => {
    const plan =
      '我会使用“文献综述”技能，先整理第一阶段的可编辑草稿，列出研究问题、拟议检索策略及所需证据与数据；待您确认或修改后，再执行外部检索。'
    expect(plan).toHaveLength(66)
    expect(detectPhi(plan).filter((span) => span.category === 'PERSON_NAME')).toEqual([])
  })

  it('releases the 72-character paper-writing plan', () => {
    const plan =
      '我会先使用研究交付与论文叙事相关 Skill，整理“论文写作”第一阶段的可编辑草稿；暂不开展检索、数据分析或后续阶段，待您确认研究范围后再继续。'
    expect(plan).toHaveLength(72)
    expect(detectPhi(plan).filter((span) => span.category === 'PERSON_NAME')).toEqual([])
  })

  // The four segments the previous build reported on their own (offset 27/49/58 and 42 of the two
  // fields). Pinning the segments keeps a future rule change from reading one of them as a name again.
  it.each(['列出研究问题', '待您确认或修改后', '再执行外部检索', '暂不开展检索'])(
    'releases the segment %s',
    (text) => {
      expect(namesOf(text)).toEqual([])
    }
  )
})

// PR #278 retest: literature and Notebook follow-up turns opened a privacy review because
// guess-segment read ordinary assistant clauses as person names. Those clauses are 6-7 characters,
// inside the kanji-name window, and they contain simplified Chinese characters that Japanese names
// do not use.
describe('assistant follow-up clauses are not names', () => {
  it.each([
    '几何检查已通过，柱高与给定数值一致。接下来查看成图，确认预览可读后再发布。',
    '第一次连接器调用在发出前被拦截。没有返回题录。我改为分别调用三个来源，确认是哪一次触发了拦截。',
    '几何检查已通过',
    '接下来查看成图',
    '没有返回题录',
    '解析メモ'
  ])('releases the follow-up clause %s', (text) => {
    expect(namesOf(text)).toEqual([])
  })

  it.each(['山田太郎', '佐藤 花子', '椎名凛太郎', '勅使河原剛太朗', '長谷川太郎左衛門'])(
    'still masks the reviewed name %s',
    (text) => {
      expect(namesOf(text)).toContain(text)
    }
  )
})

// #266: the detector keeps its shape judgement — a span inside a UUID is still reported here — and the
// field scope in gate.ts decides whether that span is patient text. These pin the helper the gate uses.
describe('UUID containment is a field decision (#266)', () => {
  const uuid = '2af61efc-fbe4-4dbb-96a1-406580686117'
  const text = `version_id: ${uuid}`
  const tailStart = text.indexOf('406580686117')

  it('finds a span entirely inside the uuid', () => {
    expect(insideUuidIdentifier(text, tailStart, tailStart + 12)).toBe(true)
  })

  it('does not treat a span that reaches outside the uuid as inside', () => {
    const uuidStart = text.indexOf(uuid)
    expect(insideUuidIdentifier(text, uuidStart - 2, uuidStart + 6)).toBe(false)
    expect(
      insideUuidIdentifier(text, uuidStart + uuid.length - 4, uuidStart + uuid.length + 2)
    ).toBe(false)
  })

  it('does not treat the same digits outside a uuid as inside', () => {
    expect(insideUuidIdentifier('406580686117', 0, 12)).toBe(false)
  })

  it('keeps detectPhi reporting the shape inside a uuid', () => {
    const spans = detectPhi(`artifact_id: ${uuid}`)
    expect(spans.map((span) => span.category)).toContain('MY_NUMBER')
  })
})

describe('My Number check digit and context', () => {
  const myNumbers = (text: string): string[] =>
    detectPhi(text)
      .filter((span) => span.category === 'MY_NUMBER' && isPatientMyNumber(text, span))
      .map((span) => span.text)

  it('keeps a labelled My Number even when the check digit is wrong', () => {
    expect(myNumbers('マイナンバー：123456789012')).toEqual(['123456789012'])
    expect(myNumbers('個人番号 111122223333')).toEqual(['111122223333'])
  })

  it('keeps a gold 資格確認 row whose checksum is invalid', () => {
    expect(myNumbers('資格確認：8357 6310 5771')).toEqual(['8357 6310 5771'])
  })

  it('keeps a bare My Number whose check digit is valid', () => {
    expect(myNumbers('110899100077')).toEqual(['110899100077'])
  })

  it('does not treat a bare 12-digit public identifier as a My Number', () => {
    expect(myNumbers('406580686117')).toEqual([])
    expect(myNumbers('pmid list 432651154320')).toEqual([])
    expect(myNumbers('pmid: 432651154321')).toEqual([])
  })
})
