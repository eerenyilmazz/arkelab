// @ts-nocheck
// Moved verbatim from team.cjs (ADR-007); types are added in a later change.
const { text } = require("../domain/knowledge-catalog.cjs");

/** Records measured or estimated token usage events once per source and event id. */
class UsageService {
  constructor({ store, projects, now = () => new Date().toISOString() }) {
    Object.assign(this, { store, projects, now });
  }

  add(event) {
    const data = this.store.state();
    const source = text(event.source),
      eventId = text(event.eventId);
    if (
      data.usage.some((e) => e.source === source && e.eventId === eventId)
    )
      return this.store.save();
    if (!["measured", "estimated", "unknown"].includes(event.quality))
      throw Error("Invalid measurement quality");
    const entry = {
      source,
      eventId,
      quality: event.quality,
      projectId: event.projectId,
      sessionId: event.sessionId || null,
      provider: text(event.provider),
      at: this.now(),
      input: null,
      output: null,
    };
    this.projects.get(entry.projectId);
    for (const key of ["input", "output"])
      if (event[key] != null) {
        if (!Number.isSafeInteger(event[key]) || event[key] < 0)
          throw Error("Invalid token count");
        entry[key] = event[key];
      }
    if(event.model!=null){if(typeof event.model!=='string'||!event.model.trim()||event.model.length>200)throw Error('Invalid model name');entry.model=event.model;}
    for(const key of ['cachedInput','cacheWriteInput','reasoningOutput'])if(event[key]!=null){if(!Number.isSafeInteger(event[key])||event[key]<0)throw Error('Invalid usage detail');entry[key]=event[key];}
    if (entry.quality === "unknown") entry.input = entry.output = null;
    data.usage.push(entry);
    return this.store.save();
  }
}

module.exports = { UsageService };
