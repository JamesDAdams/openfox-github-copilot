import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { LLMMessage } from 'openfox/provider'
import { GitHubCopilotTransportAdapter } from './copilot.js'
import type { GitHubCopilotAuthAdapter } from '../auth/github-browser-auth.js'

const IMAGE_DATA_URL = 'data:image/png;base64,AAAA'

const imageAttachment = {
  id: 'img-1',
  filename: 'shot.png',
  mimeType: 'image/png',
  size: 100,
  data: IMAGE_DATA_URL,
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function sseResponse(body: string): Response {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

interface CapturedRequest {
  url: string
  body: Record<string, unknown>
  headers: Record<string, string>
}

function stubFetch(): CapturedRequest[] {
  const captured: CapturedRequest[] = []
  const models = {
    data: [
      {
        id: 'claude-haiku-5.5',
        name: 'Claude Haiku 5.5',
        capabilities: { type: 'chat', limits: { max_context_window_tokens: 200000 }, supports: { vision: true } },
        supported_endpoints: ['/chat/completions'],
      },
      {
        id: 'gpt-5.6-luna',
        name: 'GPT 5.6 Luna',
        capabilities: { type: 'chat', limits: { max_context_window_tokens: 400000 }, supports: { vision: true } },
        supported_endpoints: ['/responses'],
      },
    ],
  }

  const fakeFetch = vi.fn(async (input: unknown, init?: { body?: string; headers?: Record<string, string> }) => {
    const url = String(input)

    if (url.includes('api.githubcopilot.com') && url.endsWith('/models')) {
      return jsonResponse(models)
    }

    if (!url.includes('api.githubcopilot.com')) {
      return new Response('not found', { status: 404 })
    }

    captured.push({
      url,
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      headers: { ...(init?.headers ?? {}) },
    })

    return sseResponse('data: [DONE]\n\n')
  })

  vi.stubGlobal('fetch', fakeFetch)
  return captured
}

function createTransport(): { transport: GitHubCopilotTransportAdapter; listModels: () => Promise<void> } {
  const auth = {
    getAccessContext: async () => ({
      accessToken: 'copilot-token',
      headers: { Authorization: 'Bearer copilot-token' },
    }),
    refreshCopilotToken: async () => {},
  } as unknown as GitHubCopilotAuthAdapter

  const transport = new GitHubCopilotTransportAdapter(auth)
  return {
    transport,
    listModels: async () => {
      await transport.listModels({ providerId: 'github-copilot', credentialRef: 'cred' })
    },
  }
}

describe('GitHubCopilotTransportAdapter multimodal attachments', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('/chat/completions', () => {
    it('serializes an image into an image_url part', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        { messages: [{ role: 'user', content: 'look', attachments: [imageAttachment] } as LLMMessage] },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'claude-haiku-5.5' },
      )

      const call = captured.find((c) => c.url.endsWith('/chat/completions'))
      expect(call).toBeDefined()
      expect((call!.body['messages'] as unknown[])[0]).toEqual({
        role: 'user',
        content: [
          { type: 'text', text: 'look' },
          { type: 'image_url', image_url: { url: IMAGE_DATA_URL } },
        ],
      })
    })

    it('sends the vision header when an image is present', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        { messages: [{ role: 'user', content: 'look', attachments: [imageAttachment] } as LLMMessage] },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'claude-haiku-5.5' },
      )

      const call = captured.find((c) => c.url.endsWith('/chat/completions'))
      expect(call!.headers['Copilot-Vision-Request']).toBe('true')
    })

    it('keeps a plain string content and no vision header without attachments', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        { messages: [{ role: 'user', content: 'hello' }] },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'claude-haiku-5.5' },
      )

      const call = captured.find((c) => c.url.endsWith('/chat/completions'))
      expect((call!.body['messages'] as unknown[])[0]).toEqual({ role: 'user', content: 'hello' })
      expect(call!.headers['Copilot-Vision-Request']).toBeUndefined()
    })

    it('sends an empty string, never null, for empty tool message content', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        {
          messages: [
            { role: 'user', content: 'Run it' },
            {
              role: 'assistant',
              content: '',
              toolCalls: [{ id: 'call-1', name: 'run_command', arguments: { command: 'ls' } }],
            },
            { role: 'tool', content: '', toolCallId: 'call-1' },
          ],
        },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'claude-haiku-5.5' },
      )

      const call = captured.find((c) => c.url.endsWith('/chat/completions'))
      const toolMessage = (call!.body['messages'] as any[]).find((m) => m.role === 'tool')
      expect(toolMessage).toBeDefined()
      expect(toolMessage.content).toBe('')
      expect(toolMessage.content).not.toBeNull()
    })

    it('does not turn non-image attachments into image parts', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        {
          messages: [
            {
              role: 'user',
              content: 'notes',
              attachments: [{ id: 't1', filename: 'a.txt', mimeType: 'text/plain', size: 3, data: 'hi!' }],
            } as unknown as LLMMessage,
          ],
        },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'claude-haiku-5.5' },
      )

      const call = captured.find((c) => c.url.endsWith('/chat/completions'))
      const message = (call!.body['messages'] as Array<{ content: unknown }>)[0]
      expect(typeof message!.content).toBe('string')
      expect(call!.headers['Copilot-Vision-Request']).toBeUndefined()
    })

    it('keeps a PDF reference in the content instead of dropping it', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        {
          messages: [
            {
              role: 'user',
              content: 'summarize',
              attachments: [
                {
                  id: 'p1',
                  filename: 'report.pdf',
                  mimeType: 'application/pdf',
                  size: 999,
                  data: 'data:application/pdf;base64,AAAA',
                },
              ],
            } as unknown as LLMMessage,
          ],
        },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'claude-haiku-5.5' },
      )

      const call = captured.find((c) => c.url.endsWith('/chat/completions'))
      const message = (call!.body['messages'] as Array<{ content: string }>)[0]
      expect(typeof message!.content).toBe('string')
      expect(message!.content).toContain('summarize')
      expect(message!.content).toContain('report.pdf')
    })
  })

  describe('/responses', () => {
    it('serializes an image into an input_image part', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        { messages: [{ role: 'user', content: 'look', attachments: [imageAttachment] } as LLMMessage] },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'gpt-5.6-luna' },
      )

      const call = captured.find((c) => c.url.endsWith('/responses'))
      expect(call).toBeDefined()
      expect((call!.body['input'] as unknown[])[0]).toEqual({
        role: 'user',
        content: [
          { type: 'input_text', text: 'look' },
          { type: 'input_image', image_url: IMAGE_DATA_URL },
        ],
      })
    })

    it('sends the vision header when an image is present earlier in the thread', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        {
          messages: [
            { role: 'user', content: 'look', attachments: [imageAttachment] } as LLMMessage,
            { role: 'assistant', content: 'I see a screenshot.' },
            { role: 'user', content: 'and now?' },
          ],
        },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'gpt-5.6-luna' },
      )

      const call = captured.find((c) => c.url.endsWith('/responses'))
      expect(call!.headers['Copilot-Vision-Request']).toBe('true')
    })

    it('keeps a plain string content and no vision header without attachments', async () => {
      const captured = stubFetch()
      const { transport, listModels } = createTransport()
      await listModels()

      await transport.complete(
        { messages: [{ role: 'user', content: 'hello' }] },
        { providerId: 'github-copilot', credentialRef: 'cred', model: 'gpt-5.6-luna' },
      )

      const call = captured.find((c) => c.url.endsWith('/responses'))
      expect((call!.body['input'] as unknown[])[0]).toEqual({ role: 'user', content: 'hello' })
      expect(call!.headers['Copilot-Vision-Request']).toBeUndefined()
    })
  })
})
