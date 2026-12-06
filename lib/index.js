// src/index.ts
import z from "@deepseek-ai/schemastery";
var name = "dsh-prompt-overrides";
var inject = ["systemPrompt"];
var Config = z.object({
  sections: z.array(z.object({
    name: z.string().min(1).required(),
    text: z.string().required()
  })).min(1).required()
});
function apply(ctx, config) {
  if (config.sections.length === 0) {
    throw new Error("dsh-prompt-overrides: sections must not be empty");
  }
  const overrides = /* @__PURE__ */ new Map();
  for (const section of config.sections) {
    if (section.name.trim().length === 0) {
      throw new Error("dsh-prompt-overrides: section name must not be blank");
    }
    if (overrides.has(section.name)) {
      throw new Error(`dsh-prompt-overrides: section "${section.name}" is listed more than once`);
    }
    overrides.set(section.name, section.text);
  }
  const warnedComplete = /* @__PURE__ */ new Set();
  let announcedMissing = false;
  ctx.on("system-prompt/assemble", async (_assembly, _context, next) => {
    const result = await next();
    let changed = false;
    const sections = result.sections.map((section) => {
      const text = overrides.get(section.name);
      if (text === void 0) return section;
      if (section.retire === true) return section;
      if (section.complete === true) {
        if (!warnedComplete.has(section.name)) {
          warnedComplete.add(section.name);
          ctx.logger.warn(`dsh-prompt-overrides: "${section.name}" is a complete prompt section; the assembly waterfall cannot override it`);
        }
        return section;
      }
      if (section.text === text) return section;
      changed = true;
      return { ...section, text };
    });
    if (!announcedMissing) {
      announcedMissing = true;
      const present = new Set(sections.map((section) => section.name));
      for (const sectionName of overrides.keys()) {
        if (!present.has(sectionName)) {
          ctx.logger.warn(`dsh-prompt-overrides: no section "${sectionName}" in the first assembly; the override applies if the section appears later`);
        }
      }
    }
    return changed ? { ...result, sections } : result;
  }, { prepend: true });
}
export {
  Config,
  apply,
  inject,
  name
};
//# sourceMappingURL=index.js.map
