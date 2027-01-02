import { describe, expect, it } from 'vitest'

import {
  anthropicToResponses,
  chatToResponses,
  countAnthropicInputTokens,
  responsesToAnthropic,
  responsesToChat,
  sanitizeXaiResponsesRequest
} from './xai-protocol'

describe('xAI protocol projection', () => {
  it('maps Anthropic messages and tools to Responses', () => {
    const request = anthropicToResponses(
      {
        system: 'Be concise.',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
        tools: [{ name: 'lookup', input_schema: { type: 'object' } }],
        max_tokens: 256
      },
      'grok-4.6'
    )
    expect(request).toMatchObject({
      model: 'grok-4.6',
      instructions: 'Be concise.',
      max_output_tokens: 256,
      tools: [{ type: 'function', name: 'lookup' }]
    })
  })

  it('keeps primitive Anthropic message content as text instead of a string array', () => {
    const request = anthropicToResponses(
      { messages: [{ role: 'user', content: 'hello' }] },
      'grok-4.6'
    )
    expect(request.input).toEqual([{ role: 'user', content: 'hello' }])
  })

  it('maps Chat Completions and tool history to Responses', () => {
    const request = chatToResponses(
      {
        messages: [
          { role: 'system', content: 'Use evidence.' },
          { role: 'tool', tool_call_id: 'call_1', content: '42' }
        ],
        reasoning_effort: 'xhigh',
        tools: [{ type: 'function', function: { name: 'lookup' } }],
        tool_choice: { type: 'function', function: { name: 'lookup' } }
      },
      'grok-4.6'
    )
    expect(request).toMatchObject({
      instructions: 'Use evidence.',
      reasoning: { effort: 'xhigh' },
      tools: [{ type: 'function', name: 'lookup' }],
      tool_choice: { type: 'function', name: 'lookup' },
      input: [{ type: 'function_call_output', call_id: 'call_1', output: '42' }]
    })
  })

  it('omits empty assistant Chat messages when projecting tool-call history', () => {
    const request = chatToResponses(
      {
        messages: [
          {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: { name: 'lookup', arguments: '{"q":"x"}' }
              }
            ]
          },
          { role: 'tool', tool_call_id: 'call_1', content: '42' }
        ]
      },
      'grok-4.6'
    )
    expect(request.input).toEqual([
      {
        type: 'function_call',
        call_id: 'call_1',
        name: 'lookup',
        arguments: '{"q":"x"}'
      },
      { type: 'function_call_output', call_id: 'call_1', output: '42' }
    ])
  })

  it('maps Responses output to both downstream response shapes', () => {
    const response = {
      id: 'resp_1',
      output: [
        { type: 'message', content: [{ type: 'output_text', text: 'Answer' }] },
        { type: 'function_call', call_id: 'call_1', name: 'lookup', arguments: '{"q":"x"}' }
      ],
      usage: {
        input_tokens: 10,
        input_tokens_details: { cached_tokens: 4 },
        output_tokens: 5,
        output_tokens_details: { reasoning_tokens: 2 }
      }
    }
    expect(responsesToAnthropic(response, 'grok-4.6')).toMatchObject({
      type: 'message',
      content: [
        { type: 'text', text: 'Answer' },
        { type: 'tool_use', name: 'lookup' }
      ]
    })
    expect(responsesToChat(response, 'grok-4.6')).toMatchObject({
      object: 'chat.completion',
      choices: [{ finish_reason: 'tool_calls' }],
      usage: {
        total_tokens: 15,
        prompt_tokens_details: { cached_tokens: 4 },
        completion_tokens_details: { reasoning_tokens: 2 }
      }
    })
  })

  it('removes unsupported fields and estimates token counts locally', () => {
    expect(
      sanitizeXaiResponsesRequest({
        prompt_cache_retention: '24h',
        safety_identifier: 'secret',
        external_web_access: true,
        previous_response_id: null,
        input: [{ role: 'user', content: 'hello' }]
      })
    ).toEqual({ input: [{ role: 'user', content: 'hello' }] })
    expect(
      countAnthropicInputTokens({ messages: [{ role: 'user', content: 'hello world' }] })
    ).toBeGreaterThan(0)
  })

  it('strips Codex hosted web_search external_web_access without rewriting schemas or tool output', () => {
    const schema = {
      type: 'object',
      properties: { external_web_access: { type: 'boolean' } }
    }
    const toolOutput = { external_web_access: false }
    const body = {
      input: [
        {
          type: 'function_call_output',
          call_id: 'call_1',
          output: toolOutput
        },
        {
          type: 'additional_tools',
          tools: [{ type: 'web_search', external_web_access: true }]
        }
      ],
      tools: [
        { type: 'function', name: 'audit', parameters: schema },
        { type: 'web_search', external_web_access: false },
        { type: 'web_search_preview', external_web_access: true, search_context_size: 'low' }
      ],
      additional_tools: [{ type: 'web_search', external_web_access: false }]
    }
    const original = structuredClone(body)

    expect(sanitizeXaiResponsesRequest(body)).toEqual({
      input: [
        {
          type: 'function_call_output',
          call_id: 'call_1',
          output: toolOutput
        },
        {
          type: 'additional_tools',
          tools: [{ type: 'web_search' }]
        }
      ],
      tools: [
        { type: 'function', name: 'audit', parameters: schema },
        { type: 'web_search' },
        { type: 'web_search_preview', search_context_size: 'low' },
        { type: 'web_search' }
      ]
    })
    expect(body).toEqual(original)
  })

  it('omits unsupported reasoning effort none for grok-4.7 while keeping other reasoning fields', () => {
    const body = {
      model: 'grok-4.7',
      input: 'Reply with a single connectivity sentence.',
      reasoning: { effort: 'none', summary: 'auto' },
      reasoning_effort: 'none'
    }
    const original = structuredClone(body)

    expect(sanitizeXaiResponsesRequest(body)).toEqual({
      model: 'grok-4.7',
      input: 'Reply with a single connectivity sentence.',
      reasoning: { summary: 'auto' }
    })
    expect(body).toEqual(original)
  })

  it('drops an empty reasoning object after removing unsupported effort none', () => {
    expect(
      sanitizeXaiResponsesRequest({
        model: 'grok-4.7',
        input: 'hello',
        reasoning: { effort: 'none' }
      })
    ).toEqual({ model: 'grok-4.7', input: 'hello' })
  })

  it('keeps reasoning effort none for grok-4.3', () => {
    expect(
      sanitizeXaiResponsesRequest({
        model: 'grok-4.3',
        input: 'hello',
        reasoning: { effort: 'none' }
      })
    ).toEqual({
      model: 'grok-4.3',
      input: 'hello',
      reasoning: { effort: 'none' }
    })
  })

  it('preserves supported grok-4.7 reasoning efforts', () => {
    expect(
      sanitizeXaiResponsesRequest({
        model: 'grok-4.7',
        input: 'hello',
        reasoning: { effort: 'xhigh' }
      })
    ).toEqual({
      model: 'grok-4.7',
      input: 'hello',
      reasoning: { effort: 'xhigh' }
    })
  })

  it('drops tool_choice when tools are missing or empty', () => {
    expect(
      sanitizeXaiResponsesRequest({
        model: 'grok-4.7',
        input: 'hello',
        tools: [],
        tool_choice: 'auto'
      })
    ).toEqual({ model: 'grok-4.7', input: 'hello' })
    expect(
      sanitizeXaiResponsesRequest({
        model: 'grok-4.7',
        input: 'hello',
        tool_choice: 'auto'
      })
    ).toEqual({ model: 'grok-4.7', input: 'hello' })
  })

  it('keeps tool_choice when tools remain after sanitizing', () => {
    expect(
      sanitizeXaiResponsesRequest({
        model: 'grok-4.7',
        input: 'hello',
        tools: [{ type: 'function', name: 'lookup' }],
        tool_choice: 'auto'
      })
    ).toEqual({
      model: 'grok-4.7',
      input: 'hello',
      tools: [{ type: 'function', name: 'lookup' }],
      tool_choice: 'auto'
    })
  })

  it('omits null reasoning content on replayed Codex items without dropping ciphertext', () => {
    const body = {
      model: 'grok-4.7',
      input: [
        { role: 'user', content: 'Generate a chart.' },
        {
          type: 'reasoning',
          id: 'rs_1',
          summary: [{ type: 'summary_text', text: 'Plan the figure.' }],
          content: null,
          encrypted_content: 'cipher-1'
        },
        {
          type: 'function_call',
          call_id: 'call_1',
          name: 'notebook_execute',
          arguments: '{}'
        },
        { type: 'function_call_output', call_id: 'call_1', output: 'ok' }
      ]
    }
    const original = structuredClone(body)

    expect(sanitizeXaiResponsesRequest(body)).toEqual({
      model: 'grok-4.7',
      input: [
        { role: 'user', content: 'Generate a chart.' },
        {
          type: 'reasoning',
          id: 'rs_1',
          summary: [{ type: 'summary_text', text: 'Plan the figure.' }],
          encrypted_content: 'cipher-1'
        },
        {
          type: 'function_call',
          call_id: 'call_1',
          name: 'notebook_execute',
          arguments: '{}'
        },
        { type: 'function_call_output', call_id: 'call_1', output: 'ok' }
      ]
    })
    expect(body).toEqual(original)
  })

  it('omits other null reasoning sequence fields and keeps populated reasoning content', () => {
    expect(
      sanitizeXaiResponsesRequest({
        model: 'grok-4.7',
        input: [
          {
            type: 'reasoning',
            id: 'rs_2',
            summary: null,
            content: [{ type: 'reasoning_text', text: 'step' }],
            encrypted_content: null
          }
        ]
      })
    ).toEqual({
      model: 'grok-4.7',
      input: [
        {
          type: 'reasoning',
          id: 'rs_2',
          content: [{ type: 'reasoning_text', text: 'step' }]
        }
      ]
    })
  })

  it('omits Chat Completions reasoning_effort none when projecting grok-4.7', () => {
    expect(
      chatToResponses(
        {
          model: 'grok-4.7',
          messages: [{ role: 'user', content: 'hello' }],
          reasoning_effort: 'none',
          tool_choice: 'auto'
        },
        'grok-4.7'
      )
    ).toEqual({
      model: 'grok-4.7',
      stream: false,
      input: [{ role: 'user', content: 'hello' }]
    })
  })
})
