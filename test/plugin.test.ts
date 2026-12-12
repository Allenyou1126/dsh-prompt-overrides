import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { createScope } from '@deepseek-ai/dsh-scope'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import SessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import * as plugin from '../src/index.ts'

interface OverrideConfig {
  sections: { name: string; text: string }[]
}

const contexts: Context[] = []
const scopes: { dispose(): Promise<void> }[] = []

afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose()
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

async function harness(): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt, { includeHarnessIdentity: false })
  return ctx
}

async function mountPreset(ctx: Context, key: object, config: OverrideConfig): Promise<void> {
  const scope = createScope(ctx, key)
  scopes.push(scope)
  await scope.ctx.plugin(plugin, config)
}

function textOf(assembly: { sections: readonly { name: string; text: string }[] }, name: string): string | undefined {
  return assembly.sections.find(section => section.name === name)?.text
}

describe('prompt section overrides', () => {
  it('replaces the named section inside the preset scope and preserves placement', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:target', order: 100, text: 'original' })
    ctx.systemPrompt.section({ name: 'probe:other', order: 200, text: 'other' })
    const key = {}
    await mountPreset(ctx, key, { sections: [{ name: 'probe:target', text: 'overridden' }] })

    const scoped = await ctx.systemPrompt.assemble({ scope: key })
    assert.equal(textOf(scoped, 'probe:target'), 'overridden')
    assert.equal(scoped.sections.find(section => section.name === 'probe:target')?.order, 100)
    assert.equal(textOf(scoped, 'probe:other'), 'other')

    const unscoped = await ctx.systemPrompt.assemble()
    assert.equal(textOf(unscoped, 'probe:target'), 'original')
  })

  it('applies to descendant agent scopes but not sibling scopes', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:target', order: 100, text: 'original' })
    const presetKey = {}
    await mountPreset(ctx, presetKey, { sections: [{ name: 'probe:target', text: 'overridden' }] })

    const childKey = {}
    const child = createScope(ctx, childKey, { parent: presetKey })
    scopes.push(child)
    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: childKey }), 'probe:target'), 'overridden')

    const siblingKey = {}
    const sibling = createScope(ctx, siblingKey)
    scopes.push(sibling)
    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: siblingKey }), 'probe:target'), 'original')
  })

  it('applies to a section registered after the plugin mounts', async () => {
    const ctx = await harness()
    const key = {}
    await mountPreset(ctx, key, { sections: [{ name: 'probe:lazy', text: 'overridden' }] })
    ctx.systemPrompt.section({ name: 'probe:lazy', order: 300, text: 'original' })

    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: key }), 'probe:lazy'), 'overridden')
  })

  it('fills a registered section whose current text is empty', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:empty', order: 10, text: '' })
    const key = {}
    await mountPreset(ctx, key, { sections: [{ name: 'probe:empty', text: 'filled' }] })

    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: key }), 'probe:empty'), 'filled')
  })

  it('clears a section when the override text is empty', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:clear', order: 10, text: 'remove me' })
    const key = {}
    await mountPreset(ctx, key, { sections: [{ name: 'probe:clear', text: '' }] })

    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: key }), 'probe:clear'), '')
  })

  it('overrides several sections in one row', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:first', order: 10, text: 'first' })
    ctx.systemPrompt.section({ name: 'probe:second', order: 20, text: 'second' })
    const key = {}
    await mountPreset(ctx, key, {
      sections: [
        { name: 'probe:first', text: 'FIRST' },
        { name: 'probe:second', text: 'SECOND' },
      ],
    })

    const assembly = await ctx.systemPrompt.assemble({ scope: key })
    assert.equal(textOf(assembly, 'probe:first'), 'FIRST')
    assert.equal(textOf(assembly, 'probe:second'), 'SECOND')
  })

  it('restores the original text when the preset scope is disposed', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:target', order: 100, text: 'original' })
    const key = {}
    const scope = createScope(ctx, key)
    scopes.push(scope)
    await scope.ctx.plugin(plugin, { sections: [{ name: 'probe:target', text: 'overridden' }] })

    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: key }), 'probe:target'), 'overridden')
    await scope.dispose()
    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: key }), 'probe:target'), 'original')
  })

  it('preserves the section interpolation setting', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:literal', order: 10, text: '{{model}}', interpolate: false })
    const key = {}
    await mountPreset(ctx, key, { sections: [{ name: 'probe:literal', text: '{{not_a_variable}}' }] })

    const assembly = await ctx.systemPrompt.assemble({ scope: key })
    assert.match(renderPrompt(assembly), /\{\{not_a_variable\}\}/)
  })

  it('leaves complete sections to the registry', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:complete', order: 50, text: 'complete-original', complete: true })
    const key = {}
    await mountPreset(ctx, key, { sections: [{ name: 'probe:complete', text: 'ignored' }] })

    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: key }), 'probe:complete'), 'complete-original')
  })

  it('wins over other presentation listeners for the same section', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:target', order: 100, text: 'original' })
    const key = {}
    const scope = createScope(ctx, key)
    scopes.push(scope)
    await scope.ctx.plugin({
      name: 'other-presenter',
      inject: ['systemPrompt'],
      apply(child: Context) {
        child.on('system-prompt/assemble', async (_assembly, _context, next) => {
          const result = await next()
          return {
            ...result,
            sections: result.sections.map(section => section.name === 'probe:target'
              ? { ...section, text: 'other' }
              : section),
          }
        })
      },
    })
    await scope.ctx.plugin(plugin, { sections: [{ name: 'probe:target', text: 'overridden' }] })

    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: key }), 'probe:target'), 'overridden')
  })

  it('lets a later row win when two rows override the same section', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:target', order: 100, text: 'original' })
    const key = {}
    const scope = createScope(ctx, key)
    scopes.push(scope)
    await scope.ctx.plugin(plugin, { sections: [{ name: 'probe:target', text: 'first' }] })
    await scope.ctx.plugin(plugin, { sections: [{ name: 'probe:target', text: 'second' }] })

    assert.equal(textOf(await ctx.systemPrompt.assemble({ scope: key }), 'probe:target'), 'second')
  })

  it('does not inject a section that is not registered', async () => {
    const ctx = await harness()
    ctx.systemPrompt.section({ name: 'probe:other', order: 100, text: 'other' })
    const key = {}
    await mountPreset(ctx, key, { sections: [{ name: 'probe:missing', text: 'injected' }] })

    const assembly = await ctx.systemPrompt.assemble({ scope: key })
    assert.equal(assembly.sections.some(section => section.name === 'probe:missing'), false)
    assert.equal(textOf(assembly, 'probe:other'), 'other')
  })
})

describe('configuration validation', () => {
  it('rejects an empty section list', async () => {
    const ctx = await harness()
    const scope = createScope(ctx, {})
    scopes.push(scope)
    await assert.rejects(async () => { await scope.ctx.plugin(plugin, { sections: [] }) })
  })

  it('rejects duplicate names', async () => {
    const ctx = await harness()
    const scope = createScope(ctx, {})
    scopes.push(scope)
    await assert.rejects(
      async () => await scope.ctx.plugin(plugin, {
        sections: [
          { name: 'probe:target', text: 'one' },
          { name: 'probe:target', text: 'two' },
        ],
      }),
      /listed more than once/,
    )
  })

  it('rejects a blank name', async () => {
    const ctx = await harness()
    const scope = createScope(ctx, {})
    scopes.push(scope)
    await assert.rejects(
      async () => await scope.ctx.plugin(plugin, { sections: [{ name: '   ', text: 'text' }] }),
      /must not be blank/,
    )
  })
})
