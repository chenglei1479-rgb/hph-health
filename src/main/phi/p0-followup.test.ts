import { afterEach, describe, expect, it, vi } from 'vitest'

import { PHI_BLOCK_CODE } from '../../shared/phi-block'
import { desktopNativeRequestSchema } from '../desktop-native-contract'
import { fetchProviderRequest } from '../settings/provider-fetch'
import { englishNativeTranslator } from '../locale/main-process-messages'
import { phiConfirmLabels } from './confirm'
import {
  createVaultBackedGate,
  installMachineApproval,
  installPhiConfirmer,
  installPhiGate
} from './gate'
import { createMemoryPhiVault } from './store'

const pubmedPayload = {
  articles: [
    {
      identifiers: { pmid: '38912345', doi: '10.1056/NEJMoa2026001' },
      title: 'Immune checkpoint inhibitors in unresectable hepatocellular carcinoma',
      abstract:
        'Background: Combination immunotherapy improved overall survival. Methods: Randomized trial.',
      journal: { title: 'New England Journal of Medicine', iso_abbreviation: 'N Engl J Med' },
      authors: [
        {
          last_name: 'Finn',
          fore_name: 'Richard',
          initials: 'RS',
          affiliations: [
            'Department of Medicine, University of California, Los Angeles, CA, USA. rfin@mednet.ucla.edu'
          ]
        },
        {
          last_name: 'Qin',
          fore_name: 'Shukui',
          affiliations: [
            'Nanjing Tianyinshan Hospital, Nanjing, China. Electronic address: qinsk@csco.org.cn'
          ]
        }
      ],
      publication_date: { year: '2020', month: 'May', day: '14' },
      mesh_terms: [
        'Carcinoma, Hepatocellular',
        'Antineoplastic Agents, Immunological',
        'Immune Checkpoint Inhibitors',
        'Humans'
      ],
      article_types: ['Journal Article', 'Randomized Controlled Trial'],
      citation: { volume: '382', issue: '20', pages: '1894-1905' }
    }
  ],
  count: 1
}

const drugRegulatoryPayload = {
  records: [
    {
      application_number: 'BLA125514',
      sponsor_name: 'Genentech Inc',
      brand_name: 'Tecentriq',
      openfda_generic_name: ['atezolizumab'],
      products: [{ brand_name: 'Tecentriq', dosage_form: 'Injection' }],
      last_updated: '2024-06-12'
    }
  ],
  last_updated: '2024-06-12'
}

const clinicalTrialsPayload = {
  trials: [
    {
      nct_id: 'NCT03434379',
      brief_title: 'A Study of Atezolizumab in Combination With Bevacizumab',
      sponsor: 'Hoffmann-La Roche',
      conditions: ['Hepatocellular Carcinoma'],
      start_date: '2018-03-15',
      last_updated: '2023-11-02'
    }
  ]
}

const installUnapprovedVault = (): void => {
  installMachineApproval(() => false)
  installPhiGate(createVaultBackedGate(createMemoryPhiVault()))
  installPhiConfirmer(null)
}

afterEach(() => {
  installPhiConfirmer(null)
  installMachineApproval(null)
  installPhiGate(createVaultBackedGate(createMemoryPhiVault()))
})

const send = async (
  body: unknown
): Promise<{ fetchImpl: ReturnType<typeof vi.fn>; sent: string }> => {
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
  await fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
    method: 'POST',
    body: JSON.stringify(body)
  })
  return { fetchImpl, sent: String((fetchImpl.mock.calls[0]?.[1] as RequestInit).body) }
}

describe('PR #276 remaining P0 follow-ups', () => {
  it('accepts the production PHI review payload on the desktop native schema', () => {
    const labels = phiConfirmLabels(englishNativeTranslator)
    expect(() =>
      desktopNativeRequestSchema.parse({
        kind: 'native-request',
        id: 1,
        request: {
          operation: 'phi-review',
          preview: {
            text: '{"model":"grok-4.7"}',
            highlights: [{ start: 0, end: 4, category: 'PERSON_NAME' }],
            applicationReplacements: 1
          },
          labels
        }
      })
    ).not.toThrow()
  })

  it('sends a multi-turn notebook chart follow-up of about 150KB without PHI-UNAVAILABLE-01', async () => {
    installUnapprovedVault()
    const labels = phiConfirmLabels(englishNativeTranslator)
    const confirm = vi.fn(
      async (preview: { text: string; highlights: unknown[]; applicationReplacements: number }) => {
        desktopNativeRequestSchema.parse({
          kind: 'native-request',
          id: 1,
          request: { operation: 'phi-review', preview, labels }
        })
        return { confirmed: true }
      }
    )
    installPhiConfirmer(confirm)
    const toolPad = {
      type: 'function',
      name: 'repl_execute',
      description: 'Run notebook code and return stdout for the current session.',
      parameters: { type: 'object', properties: { code: { type: 'string' } } }
    }
    const tools = Array.from({ length: 900 }, (_, index) => ({ ...toolPad, name: `tool_${index}` }))
    const chartOutput = JSON.stringify({
      runId: 'notebook-run-1798854040756-1',
      status: 'completed',
      startedAt: '2027-01-02T01:27:00.000Z',
      stdout: 'saved: fictional_bar_chart.png\nA=3 B=5 C=2\n',
      workingFiles: [{ relativePath: 'fictional_bar_chart.png', kind: 'created', size: 18432 }]
    })
    const body = {
      model: 'grok-4.7',
      tools,
      input: [
        {
          type: 'message',
          role: 'user',
          content: [
            { type: 'input_text', text: 'Plot fictional A=3, B=5, C=2 and publish the chart.' }
          ]
        },
        {
          type: 'function_call',
          call_id: 'call_nb_1',
          name: 'repl_execute',
          arguments: '{"code":"print(3)"}'
        },
        { type: 'function_call_output', call_id: 'call_nb_1', output: chartOutput },
        {
          type: 'function_call',
          call_id: 'call_nb_2',
          name: 'write_artifact_file',
          arguments: '{"path":"fictional_bar_chart.png"}'
        },
        {
          type: 'function_call_output',
          call_id: 'call_nb_2',
          output: JSON.stringify({ published: true, path: 'fictional_bar_chart.png' })
        },
        {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: '図表の確認用メモです。解析メモ' }]
        }
      ]
    }
    const serialized = JSON.stringify(body)
    expect(serialized.length).toBeGreaterThan(140_000)
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    await expect(
      fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
        method: 'POST',
        body: serialized
      })
    ).resolves.toBeInstanceOf(Response)
    expect(fetchImpl).toHaveBeenCalledOnce()
    const sent = JSON.parse(String((fetchImpl.mock.calls[0]?.[1] as RequestInit).body)) as {
      input: Array<{ output?: string }>
    }
    expect(sent.input[2]?.output).toContain('fictional_bar_chart.png')
    expect(sent.input[2]?.output).toContain('A=3 B=5 C=2')
    expect(confirm).not.toHaveBeenCalled()
  })

  it.each([
    [
      'notebook chart',
      '几何检查已通过，柱高与给定数值一致。接下来查看成图，确认预览可读后再发布。'
    ],
    [
      'literature search',
      '第一次连接器调用在发出前被拦截。没有返回题录。我改为分别调用三个来源，确认是哪一次触发了拦截。'
    ]
  ] as const)(
    'sends a benign %s follow-up without opening a privacy review',
    async (_label, assistantText) => {
      installUnapprovedVault()
      const confirm = vi.fn(async () => ({ confirmed: true }))
      installPhiConfirmer(confirm)
      const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
      await expect(
        fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
          method: 'POST',
          body: JSON.stringify({
            model: 'grok-4.7',
            input: [
              {
                type: 'message',
                role: 'user',
                content: [
                  {
                    type: 'input_text',
                    text: 'Plot fictional A=3, B=5, C=2 and publish the chart.'
                  }
                ]
              },
              {
                type: 'function_call',
                call_id: 'call_nb_1',
                name: 'repl_execute',
                arguments: '{"code":"print(3)"}'
              },
              {
                type: 'function_call_output',
                call_id: 'call_nb_1',
                output: JSON.stringify({
                  stdout: 'saved: fictional_category_counts.png\nA=3 B=5 C=2\n',
                  workingFiles: [{ relativePath: 'fictional_category_counts.png' }]
                })
              },
              {
                type: 'message',
                role: 'assistant',
                content: [{ type: 'output_text', text: assistantText }]
              }
            ]
          })
        })
      ).resolves.toBeInstanceOf(Response)
      expect(fetchImpl).toHaveBeenCalledOnce()
      expect(confirm).not.toHaveBeenCalled()
    }
  )

  it('still opens a privacy review for a labelled patient name on an approved machine', async () => {
    installMachineApproval(() => true)
    installPhiGate(createVaultBackedGate(createMemoryPhiVault()))
    const confirm = vi.fn(async () => ({ confirmed: true }))
    installPhiConfirmer(confirm)
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    await fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
      method: 'POST',
      body: JSON.stringify({
        model: 'grok-4.7',
        input: [
          {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text: '患者：山田 太郎 の経過を要約してください。' }]
          }
        ]
      })
    })
    expect(confirm).toHaveBeenCalledOnce()
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it.each([
    ['pubmed', 'search_articles', pubmedPayload, 'N Engl J Med'],
    ['japan-research', 'jstage_search', pubmedPayload, 'rfin@mednet.ucla.edu'],
    ['drug-regulatory', 'search_drug_applications', drugRegulatoryPayload, 'Tecentriq'],
    ['clinical-trials', 'search_trials', clinicalTrialsPayload, 'Hoffmann-La Roche']
  ] as const)(
    'sends realistic %s tool output through the follow-up Responses turn',
    async (connector, method, payload, needle) => {
      installUnapprovedVault()
      const { sent } = await send({
        model: 'grok-4.7',
        input: [
          {
            type: 'function_call',
            call_id: 'call_public',
            name: 'repl_execute',
            arguments: JSON.stringify({
              code: `await host.mcp("${connector}", "${method}", { query: "hepatocellular carcinoma" })`
            })
          },
          {
            type: 'function_call_output',
            call_id: 'call_public',
            output: JSON.stringify(payload)
          }
        ]
      })
      expect(sent).toContain(needle)
      expect(sent).not.toContain(PHI_BLOCK_CODE)
    }
  )

  it('still blocks fictional patient PHI in a user prompt', async () => {
    installUnapprovedVault()
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    await expect(
      fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
        method: 'POST',
        body: JSON.stringify({
          model: 'grok-4.7',
          input: [
            {
              type: 'message',
              role: 'user',
              content: [
                {
                  type: 'input_text',
                  text: '患者テスト太郎，1980-01-01生，电话 090-0000-0001，病历号 TEST-001'
                }
              ]
            }
          ]
        })
      })
    ).rejects.toMatchObject({ code: PHI_BLOCK_CODE })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('still blocks a patient CSV in notebook tool output', async () => {
    installUnapprovedVault()
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    await expect(
      fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
        method: 'POST',
        body: JSON.stringify({
          model: 'grok-4.7',
          input: [
            {
              type: 'function_call',
              call_id: 'call_csv',
              name: 'repl_execute',
              arguments: '{"code":"print(open(\\"patients.csv\\").read())"}'
            },
            {
              type: 'function_call_output',
              call_id: 'call_csv',
              output:
                '患者氏名,生年月日,電話,病歴番号\nテスト太郎,1980-01-01,090-0000-0001,TEST-001'
            }
          ]
        })
      })
    ).rejects.toMatchObject({ code: PHI_BLOCK_CODE })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('still blocks patient PHI inside a public connector query argument', async () => {
    installUnapprovedVault()
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    await expect(
      fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
        method: 'POST',
        body: JSON.stringify({
          model: 'grok-4.7',
          input: [
            {
              type: 'function_call',
              call_id: 'call_query',
              name: 'repl_execute',
              arguments: JSON.stringify({
                code: 'await host.mcp("pubmed", "search_articles", { query: "患者テスト太郎 090-0000-0001" })'
              })
            }
          ]
        })
      })
    ).rejects.toMatchObject({ code: PHI_BLOCK_CODE })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('still blocks pubmed-shaped output from a custom MCP server', async () => {
    installUnapprovedVault()
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    await expect(
      fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
        method: 'POST',
        body: JSON.stringify({
          model: 'grok-4.7',
          input: [
            {
              type: 'function_call',
              call_id: 'call_custom',
              name: 'mcp__custom_lab__search',
              arguments: '{"query":"hepatocellular carcinoma"}'
            },
            {
              type: 'function_call_output',
              call_id: 'call_custom',
              output: JSON.stringify(pubmedPayload)
            }
          ]
        })
      })
    ).rejects.toMatchObject({ code: PHI_BLOCK_CODE })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('still blocks a labelled patient record returned by a public connector follow-up', async () => {
    installUnapprovedVault()
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}'))
    await expect(
      fetchProviderRequest(fetchImpl, 'https://api.x.ai/v1/responses', {
        method: 'POST',
        body: JSON.stringify({
          model: 'grok-4.7',
          input: [
            {
              type: 'function_call',
              call_id: 'call_pubmed',
              name: 'repl_execute',
              arguments: '{"code":"await host.mcp(\\"pubmed\\",\\"search_articles\\",{})"}'
            },
            {
              type: 'function_call_output',
              call_id: 'call_pubmed',
              output: JSON.stringify({
                articles: [{ title: 'Case note', abstract: '患者：山田 太郎 カルテ番号：0098765' }]
              })
            }
          ]
        })
      })
    ).rejects.toMatchObject({ code: PHI_BLOCK_CODE })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
