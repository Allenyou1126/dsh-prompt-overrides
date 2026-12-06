/**
 * Override named system prompt sections from one agent preset's configuration.
 *
 * A same-named `ctx.systemPrompt.section()` registration would need an explicit
 * `order`, but this row's config only names sections. Replacing the text in the
 * scope-filtered assembly waterfall keeps the section's order, interpolation,
 * and registration lifecycle intact instead.
 *
 * @module index
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-system-prompt'
import z from '@deepseek-ai/schemastery'

/** Cordis plugin name. */
export const name = 'dsh-prompt-overrides'

/** The prompt registry whose assembly waterfall this row transforms. */
export const inject = ['systemPrompt']

/** One named section override. */
export interface SectionOverride {
  /** Exact prompt section name to replace. */
  name: string
  /** Replacement text; an empty string clears the section. */
  text: string
}

/** Plugin config: the section overrides this composition contributes. */
export interface Config {
  /** Section overrides; a name may appear only once. */
  sections: SectionOverride[]
}

/** Runtime schema for one section override row. */
export const Config: z<Config> = z.object({
  sections: z.array(z.object({
    name: z.string().min(1).required(),
    text: z.string().required(),
  })).min(1).required(),
})

/**
 * Register this scope's section override listener.
 *
 * The listener is prepended so its replacement lands after the rest of the
 * presentation waterfall; the replacement therefore wins over inner presenters.
 * @param ctx - preset or Host context owning the listener and its scope.
 * @param config - validated section overrides.
 */
export function apply(ctx: Context, config: Config): void {
  if (config.sections.length === 0) {
    throw new Error('dsh-prompt-overrides: sections must not be empty')
  }
  const overrides = new Map<string, string>()
  for (const section of config.sections) {
    if (section.name.trim().length === 0) {
      throw new Error('dsh-prompt-overrides: section name must not be blank')
    }
    if (overrides.has(section.name)) {
      throw new Error(`dsh-prompt-overrides: section "${section.name}" is listed more than once`)
    }
    overrides.set(section.name, section.text)
  }

  const warnedComplete = new Set<string>()
  let announcedMissing = false

  ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
    const result = await next()
    let changed = false
    const sections = result.sections.map((section) => {
      const text = overrides.get(section.name)
      if (text === undefined) return section
      if (section.retire === true) return section
      if (section.complete === true) {
        if (!warnedComplete.has(section.name)) {
          warnedComplete.add(section.name)
          ctx.logger.warn(`dsh-prompt-overrides: "${section.name}" is a complete prompt section; the assembly waterfall cannot override it`)
        }
        return section
      }
      if (section.text === text) return section
      changed = true
      return { ...section, text }
    })

    if (!announcedMissing) {
      announcedMissing = true
      const present = new Set(sections.map(section => section.name))
      for (const sectionName of overrides.keys()) {
        if (!present.has(sectionName)) {
          ctx.logger.warn(`dsh-prompt-overrides: no section "${sectionName}" in the first assembly; the override applies if the section appears later`)
        }
      }
    }

    return changed ? { ...result, sections } : result
  }, { prepend: true })
}
