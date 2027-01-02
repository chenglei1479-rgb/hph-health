import { createConnectorRegistry, ParserEngine } from '@aipoch/connector-core'
import { JAPAN_RESEARCH_TOOLS } from '@aipoch/connector-builtins/japan-research'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createClosedGate,
  createVaultBackedGate,
  installMachineApproval,
  installPhiConfirmer,
  installPhiGate,
  PhiGateError
} from '../phi/gate'
import { ORDINARY_LABEL_VOCABULARY } from '../phi/ordinary-label'
import { createMemoryPhiVault } from '../phi/store'
import { ConnectorService, draConnectorFetchPolicy } from './service'

const fixturePhi =
  '患者：架空 太郎\n生年月日：昭和9年2月3日\nカルテ番号：0098765\nマイナンバー：123456789012\n92歳'
beforeEach(() => {
  installPhiGate(createVaultBackedGate(createMemoryPhiVault()))
  installMachineApproval(() => true)
  installPhiConfirmer(null)
})
afterEach(() => {
  vi.useRealTimers()
  installPhiConfirmer(null)
  installMachineApproval(null)
  installPhiGate(createVaultBackedGate(createMemoryPhiVault()))
})

const search = JAPAN_RESEARCH_TOOLS.find((entry) => entry.id === 'jstage_search')!
const registry = createConnectorRegistry(JAPAN_RESEARCH_TOOLS)
const serviceFor = (engine?: ParserEngine): ConnectorService =>
  new ConnectorService({
    registry,
    engine,
    getConnectors: () => ({ enabledIds: [], autoAllowIds: ['japan-research'] }),
    resolveApiKey: () => undefined
  })
const agent = { origin: 'agent' as const, sessionId: 'fiction', projectId: 'fiction' }

describe('connector query PHI boundary', () => {
  it('refuses fictional patient information before any external search request', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const engine = new ParserEngine({ fetchImpl, retries: 0, policy: draConnectorFetchPolicy })
    await expect(engine.call(search, { query: fixturePhi }, {})).rejects.toBeInstanceOf(
      PhiGateError
    )
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it.each([
    ...Object.values(ORDINARY_LABEL_VOCABULARY).flat(),
    '東病棟',
    '西病棟',
    '3階病棟',
    '内科',
    '外科',
    'glioblastoma'
  ])('preserves the main whole-query label exception: %s', async (query) => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          '<feed><status>0</status><totalResults>0</totalResults><startIndex>1</startIndex></feed>',
          { status: 200, headers: { 'content-type': 'application/xml' } }
        )
      )
    const engine = new ParserEngine({ fetchImpl, retries: 0, policy: draConnectorFetchPolicy })
    await engine.call(search, { query }, {})
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(decodeURIComponent(String(fetchImpl.mock.calls[0][0])).replace(/\+/g, ' ')).toContain(
      query
    )
  })
  it.each([
    'Lung Cancer',
    'Immune Checkpoint',
    'チェックポイント阻害薬',
    '非小細胞肺癌',
    'ペムブロリズマブ',
    '免疫チェックポイント'
  ])('sends a short scientific query on an unapproved machine: %s', async (query) => {
    installMachineApproval(() => false)
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          '<feed><status>0</status><totalResults>0</totalResults><startIndex>1</startIndex></feed>',
          { status: 200, headers: { 'content-type': 'application/xml' } }
        )
      )
    const engine = new ParserEngine({ fetchImpl, retries: 0, policy: draConnectorFetchPolicy })
    await engine.call(search, { query }, {})
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(decodeURIComponent(String(fetchImpl.mock.calls[0][0])).replace(/\+/g, ' ')).toContain(
      query
    )
  })
  it.each([
    '山田太郎',
    '仁科',
    '保科',
    '山田太郎内科',
    '山田病棟',
    '未登録ラベル',
    '患者氏名：山田太郎',
    'カルテ番号：0098765',
    '生年月日：昭和9年2月3日'
  ])('never sends a query with detected patient information: %s', async (query) => {
    const fetchImpl = vi.fn<typeof fetch>()
    const engine = new ParserEngine({ fetchImpl, retries: 0, policy: draConnectorFetchPolicy })
    await expect(engine.call(search, { query }, {})).rejects.toThrow()
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it.each(
    ['throw', 'uninitialized', 'approval-error'].flatMap((fault) =>
      ['肺癌', 'あり', '不明', '東病棟'].map((query) => [fault, query] as const)
    )
  )('sends no search request on %s for %s', async (fault, query) => {
    const fetchImpl = vi.fn<typeof fetch>()
    const engine = new ParserEngine({ fetchImpl, retries: 0, policy: draConnectorFetchPolicy })
    if (fault === 'throw') installPhiGate(createClosedGate('blocked'))
    if (fault === 'uninitialized') installPhiGate(null)
    if (fault === 'approval-error') {
      installMachineApproval(() => {
        throw new Error('approval unavailable')
      })
    }
    const assertion = expect(engine.call(search, { query }, {})).rejects.toThrow()
    await assertion
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('agent-facing connector results', () => {
  it('releases literature tool results before returning them to an agent', async () => {
    const tool = { ...search, run: vi.fn(async () => ({ records: [{ title: fixturePhi }] })) }
    const service = new ConnectorService({
      registry: createConnectorRegistry([tool]),
      getConnectors: () => ({ enabledIds: [], autoAllowIds: ['japan-research'] }),
      resolveApiKey: () => undefined
    })
    const result = JSON.stringify(
      await service.call('japan-research', search.id, { query: 'lung' }, agent)
    )
    for (const value of ['架空 太郎', '昭和9年2月3日', '0098765', '123456789012', '92歳'])
      expect(result).not.toContain(value)
  })
  it('releases PubMed article metadata without dropping the privacy gate', async () => {
    const tool = {
      ...search,
      id: 'search_articles',
      connector: 'pubmed',
      run: vi.fn(async () => ({
        articles: [
          {
            title: 'Immune checkpoint inhibitors',
            authors: [{ last_name: 'Smith', fore_name: 'Jane' }],
            publication_date: { year: '2022', month: 'Apr', day: '28' }
          }
        ],
        count: 1
      }))
    }
    const service = new ConnectorService({
      registry: createConnectorRegistry([tool]),
      getConnectors: () => ({ enabledIds: [], autoAllowIds: ['pubmed'] }),
      resolveApiKey: () => undefined
    })
    await expect(
      service.call('pubmed', 'search_articles', { query: 'immune checkpoint' }, agent)
    ).resolves.toMatchObject({ count: 1 })
  })
  it('returns public clinical-trial metadata on an unapproved machine', async () => {
    installMachineApproval(() => false)
    const tool = {
      ...search,
      id: 'search_trials',
      connector: 'clinical-trials',
      run: vi.fn(async () => ({
        trials: [
          {
            nct_id: 'NCT03040791',
            conditions: ['Prostate Cancer'],
            sponsor: 'Tang-Du Hospital',
            start_date: '2018-06-01'
          }
        ]
      }))
    }
    const service = new ConnectorService({
      registry: createConnectorRegistry([tool]),
      getConnectors: () => ({ enabledIds: [], autoAllowIds: ['clinical-trials'] }),
      resolveApiKey: () => undefined
    })
    await expect(
      service.call('clinical-trials', 'search_trials', { query: 'prostate cancer' }, agent)
    ).resolves.toMatchObject({
      trials: [
        { conditions: ['Prostate Cancer'], sponsor: 'Tang-Du Hospital', start_date: '2018-06-01' }
      ]
    })
  })
  it('returns public literature metadata, including author names and a 12-digit page id', async () => {
    installMachineApproval(() => false)
    const tool = {
      ...search,
      id: 'get_article_metadata',
      connector: 'pubmed',
      run: vi.fn(async () => ({
        articles: [
          {
            identifiers: { pmid: '43265115', doi: '10.1016/j.rmcr.2026.102572' },
            title: 'Conversion surgery after immune checkpoint inhibitor therapy',
            authors: [{ last_name: 'Noda', fore_name: 'Kento' }, '河上 裕'],
            journal: {
              title: 'Respiratory medicine case reports',
              iso_abbreviation: 'Respir Med Case Rep'
            },
            citation: { volume: '65', pages: '102572' },
            publication_date: { year: '2027', month: '01', day: '01' }
          }
        ]
      }))
    }
    const service = new ConnectorService({
      registry: createConnectorRegistry([tool]),
      getConnectors: () => ({ enabledIds: [], autoAllowIds: ['pubmed'] }),
      resolveApiKey: () => undefined
    })
    const result = (await service.call(
      'pubmed',
      'get_article_metadata',
      { query: 'immune checkpoint' },
      agent
    )) as { articles: Array<{ authors: unknown; citation: { pages: string } }> }
    expect(result.articles[0]?.authors).toEqual([
      { last_name: 'Noda', fore_name: 'Kento' },
      '河上 裕'
    ])
    expect(result.articles[0]?.citation.pages).toBe('102572')
  })
  it('returns realistic PubMed metadata with affiliations, emails, MeSH and journal abbreviations', async () => {
    installMachineApproval(() => false)
    const tool = {
      ...search,
      id: 'get_article_metadata',
      connector: 'pubmed',
      run: vi.fn(async () => ({
        articles: [
          {
            identifiers: { pmid: '38912345' },
            title: 'Immune checkpoint inhibitors in unresectable hepatocellular carcinoma',
            journal: { title: 'New England Journal of Medicine', iso_abbreviation: 'N Engl J Med' },
            authors: [
              {
                last_name: 'Finn',
                fore_name: 'Richard',
                affiliations: [
                  'Department of Medicine, University of California, Los Angeles, CA, USA. rfin@mednet.ucla.edu'
                ]
              }
            ],
            mesh_terms: ['Carcinoma, Hepatocellular', 'Immune Checkpoint Inhibitors'],
            article_types: ['Journal Article', 'Randomized Controlled Trial']
          }
        ]
      }))
    }
    const service = new ConnectorService({
      registry: createConnectorRegistry([tool]),
      getConnectors: () => ({ enabledIds: [], autoAllowIds: ['pubmed'] }),
      resolveApiKey: () => undefined
    })
    await expect(
      service.call('pubmed', 'get_article_metadata', { query: 'immune checkpoint' }, agent)
    ).resolves.toMatchObject({
      articles: [
        {
          journal: { iso_abbreviation: 'N Engl J Med' },
          authors: [{ affiliations: [expect.stringContaining('rfin@mednet.ucla.edu')] }]
        }
      ]
    })
  })
  it('returns realistic drug-regulatory metadata with sponsor, brand, generic and last_updated', async () => {
    installMachineApproval(() => false)
    const tool = {
      ...search,
      id: 'search_drug_applications',
      connector: 'drug-regulatory',
      run: vi.fn(async () => ({
        records: [
          {
            application_number: 'BLA125514',
            sponsor_name: 'Genentech Inc',
            brand_name: 'Tecentriq',
            openfda_generic_name: ['atezolizumab'],
            last_updated: '2024-06-12'
          }
        ],
        last_updated: '2024-06-12'
      }))
    }
    const service = new ConnectorService({
      registry: createConnectorRegistry([tool]),
      getConnectors: () => ({ enabledIds: [], autoAllowIds: ['drug-regulatory'] }),
      resolveApiKey: () => undefined
    })
    await expect(
      service.call('drug-regulatory', 'search_drug_applications', { query: 'atezolizumab' }, agent)
    ).resolves.toMatchObject({
      records: [
        { sponsor_name: 'Genentech Inc', brand_name: 'Tecentriq', last_updated: '2024-06-12' }
      ]
    })
  })
  it('still refuses a public connector query that contains fictional patient PHI', async () => {
    installMachineApproval(() => false)
    const fetchImpl = vi.fn<typeof fetch>()
    const engine = new ParserEngine({ fetchImpl, retries: 0, policy: draConnectorFetchPolicy })
    await expect(
      engine.call(
        search,
        { query: '患者テスト太郎，1980-01-01生，电话 090-0000-0001，病历号 TEST-001' },
        {}
      )
    ).rejects.toBeInstanceOf(PhiGateError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it('still refuses a public connector result that contains a fictional patient record', async () => {
    installMachineApproval(() => false)
    const tool = {
      ...search,
      run: vi.fn(async () => ({ records: [{ title: fixturePhi }] }))
    }
    const service = new ConnectorService({
      registry: createConnectorRegistry([tool]),
      getConnectors: () => ({ enabledIds: [], autoAllowIds: ['japan-research'] }),
      resolveApiKey: () => undefined
    })
    await expect(
      service.call('japan-research', search.id, { query: 'lung' }, agent)
    ).rejects.toThrow(/PHI-BLOCK-01|患者/)
  })
  it.each(['jrct', 'umin'])(
    'returns only non-personal %s CSV columns to the model',
    async (source) => {
      const id = source === 'jrct' ? 'jRCT1234567890' : 'UMIN000000001'
      const result = (await serviceFor().call(
        'japan-research',
        'japan_registry_search_export',
        {
          source,
          query: 'fictional',
          csv: `ID,Title,研究責任者,実施責任者,所属,電話,メール,問い合わせ先\n${id},fictional trial,架空 太郎,架空 花子,架空病院,090-0000-1234,fiction@example.invalid,架空窓口`
        },
        agent
      )) as { records: Record<string, string>[] }
      expect(Object.keys(result.records[0])).toEqual(['ID', 'Title'])
      expect(JSON.stringify(result)).not.toMatch(/架空|090-0000|fiction@/)
    }
  )
  it.each(['jrct', 'umin'])(
    'does not invoke the %s local search when the shared gate fails',
    async (source) => {
      const tool = {
        ...JAPAN_RESEARCH_TOOLS.find((entry) => entry.id === 'japan_registry_search_export')!,
        run: vi.fn()
      }
      const service = new ConnectorService({
        registry: createConnectorRegistry([tool]),
        getConnectors: () => ({ enabledIds: [], autoAllowIds: ['japan-research'] }),
        resolveApiKey: () => undefined
      })
      installPhiGate(createClosedGate('blocked'))
      await expect(
        service.call(
          'japan-research',
          tool.id,
          { source, query: 'fictional', csv: fixturePhi },
          agent
        )
      ).rejects.toThrow()
      expect(tool.run).not.toHaveBeenCalled()
    }
  )
})
