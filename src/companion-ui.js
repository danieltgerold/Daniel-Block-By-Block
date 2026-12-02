import { carriedSummary, companionRequest, explicitlyGiftsTool, mentionedItems, offlineReply, validReply } from './companion-dialogue.js';
import { companionSituation, referenceFacts } from './companion-reference.js';
import { ITEMS } from './inventory.js';

const poses = [1,2,3,2];

export class CompanionPanel {
  constructor(document, chat) {
    this.chat = chat;
    this.root = document.getElementById('companion-panel');
    this.title = document.getElementById('companion-name');
    this.log = document.getElementById('companion-log');
    this.status = document.getElementById('companion-status');
    this.field = document.getElementById('companion-message');
    this.send = document.getElementById('companion-send');
    this.suggestions = document.createElement('div');
    this.suggestions.className = 'companion-suggestions';
    this.suggestions.setAttribute('role','group');
    this.suggestions.setAttribute('aria-label','Suggested replies');
    this.root.querySelector('form').before(this.suggestions);
    this.suggestions.addEventListener('click',event => {
      const text = event.target.closest('button')?.textContent;
      if (!text || this.request) return;
      this.field.value = text;
      this.field.focus({ preventScroll:true });
    });
    this.histories = new WeakMap();
    this.root.querySelector('[data-companion-action="close"]').addEventListener('click',() => this.close());
    this.root.querySelector('form').addEventListener('submit', event => { event.preventDefault(); this.submit(); });
    this.root.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.repeat) { event.preventDefault(); event.stopPropagation(); this.close(); }
    });
    this.field.addEventListener('input', () => { if (this.mob) this.mob.mouthFrame = 0; });
  }
  get jobs() { return this.chat.controller?.world?.mobs?.companions; }
  open(mob) {
    if (!this.jobs?.available(mob)) return false;
    this.hide();
    this.mob = mob;
    const controller = this.jobs.controller, { yaw,pitch } = controller.getAim?.() ?? {};
    const hit = controller.targetBlock(controller.player,yaw,pitch);
    this.aimed = hit ? controller.world.blockAt(hit.x,hit.y,hit.z) : null;
    this.jobs.state(mob).conversing = true;
    if (!this.histories.has(mob)) this.histories.set(mob,[]);
    this.history = this.histories.get(mob);
    this.title.textContent = mob.definition.name;
    this.log.replaceChildren();
    if (this.history.length) for (const row of this.history) this.addRow(row.role,row.content);
    else this.addRow('assistant',mob.definition.id === 'verity' ? 'What do you need?' : 'Hi. Need a hand, or just stopping by?');
    this.field.value = '';
    this.chat.setMode('companion');
    this.chat.pointerLocked = false;
    this.chat.requestUnlock();
    this.root.hidden = false;
    this.field.focus({ preventScroll:true });
    this.update();
    return true;
  }
  close() {
    this.hide();
    if (this.chat.mode !== 'companion') return;
    this.chat.setMode('ready');
    this.chat.resume();
  }
  hide() {
    if (!this.mob) return;
    this.request?.abort();
    this.request = null;
    this.finishLine();
    const state = this.jobs?.state(this.mob);
    if (state) state.conversing = false;
    this.mob.mouthFrame = 0;
    this.mob = null;
    this.root.hidden = true;
    this.field.blur();
  }
  addRow(role, text) {
    const document = this.log.ownerDocument;
    const row = document.createElement('p'), speaker = document.createElement('strong'), content = document.createElement('span');
    speaker.textContent = (role === 'user' ? 'You' : this.title.textContent) + ' ';
    content.textContent = text;
    row.append(speaker,content);
    this.log.append(row);
    if (this.log.children.length > 36) this.log.firstElementChild.remove();
    this.log.scrollTop = this.log.scrollHeight;
    return content;
  }
  remember(role,content) {
    this.history.push({role,content});
    if (this.history.length > 36) this.history.shift();
  }
  finishLine() {
    if (!this.line) return;
    clearTimeout(this.line.timer);
    this.line.content.textContent = this.line.text;
    this.line.mob.mouthFrame = 0;
    this.line = null;
    this.log.scrollTop = this.log.scrollHeight;
  }
  say(text) {
    this.finishLine();
    this.remember('assistant',text);
    if (this.mob.definition.id !== 'verity' || this.log.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.addRow('assistant',text); return;
    }
    const line = this.line = { mob:this.mob,content:this.addRow('assistant',''),text,index:0,lastPose:0,phase:0,pauseUntil:0 };
    const reveal = () => {
      if (this.line !== line) return;
      const now = performance.now(), char = line.text[line.index++];
      line.content.textContent = line.text.slice(0,line.index);
      this.log.scrollTop = this.log.scrollHeight;
      if (line.index >= line.text.length) { this.finishLine(); return; }
      const punctuation = /[,.!?;:]/.test(char);
      if (punctuation) { line.mob.mouthFrame = 0; line.pauseUntil = now + 155; }
      else if (this.field.value) line.mob.mouthFrame = 0;
      else if (now >= line.pauseUntil && now - line.lastPose >= 140) {
        line.mob.mouthFrame = poses[line.phase++ % poses.length];
        line.lastPose = now;
      }
      line.timer = setTimeout(reveal,punctuation ? 155 : 24);
    };
    reveal();
  }
  async submit() {
    const text = this.field.value.trim(), mob = this.mob, jobs = this.jobs;
    if (!text || !mob || this.request || !jobs?.available(mob)) return;
    this.finishLine();
    const inventory = carriedSummary(jobs.controller.inventory), history = this.history.slice(-6);
    const state = jobs.state(mob), revision = state.revision;
    const context = { ...jobs.context(mob), aimed:this.aimed?.id ?? null };
    this.field.value = '';
    this.remember('user',text);
    this.addRow('user',text);
    const local = companionRequest(mob.definition.id,text,{ ...context,
      lastReply:history.findLast(row => row.role === 'assistant')?.content });
    if (local && (local.intent !== 'clarify' || /^(?:yes|yeah|yep|sure|okay|no)(?: please| thanks)?[.!]?$/i.test(text))) {
      const reply = local.intent === 'clarify' ? local.reply : jobs.respond(mob,local,this.aimed);
      if (reply) this.say(reply);
      this.update();
      return;
    }
    const situation = companionSituation(jobs.controller,mob);
    const request = this.request = new AbortController();
    const deadline = setTimeout(() => request.abort(),10_000);
    this.update();
    let result;
    try {
      const response = await fetch('/api/companion',{ method:'POST',signal:request.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({ npc:mob.definition.id,message:text,inventory,history,situation,context }) });
      if (!response.ok) throw new Error('Dialogue endpoint unavailable');
      result = await response.json();
      if (!validReply(result)) throw new Error('Invalid reply');
    } catch {
      if (this.request === request) {
        const ids = mentionedItems(text);
        result = local ?? offlineReply(mob.definition.id,text,inventory,referenceFacts(text,ids,inventory,situation,[]),context);
      }
    } finally { clearTimeout(deadline); }
    if (this.request !== request || this.mob !== mob || this.jobs !== jobs || !jobs.available(mob)) return;
    this.request = null;
    if (state.revision !== revision) {
      this.say('Things changed while we were talking. Could you ask again?');
      this.update();
      return;
    }
    // A game question may mention the same verbs as work. Estimates and advice never start work.
    if (/^(?:how|why|what|where) (?:do|does|can|would|should) (?:i|players?)\b/i.test(text) && !['talk','clarify'].includes(result.intent)) {
      result = offlineReply(mob.definition.id,text,inventory,referenceFacts(text,mentionedItems(text),inventory,situation,[]),context);
    }
    if (result.toolTerms === 'gift' && !explicitlyGiftsTool(text)) {
      result = result.intent === 'lend' ? { ...result, toolTerms:'loan' }
        : { intent:'clarify',reply:'Should I return the tool when the work is done?' };
    }
    if (result.intent === 'gift') {
      result = { intent:'clarify',reply:'Is that a gift, or payment for a job?' };
    }
    if (result.intent === 'accept' && (!/\b(?:yes|yeah|yep|agreed?|accept|deal|go ahead|sounds good|works for me)\b/i.test(text)
        || /\b(?:no|not|but|if|unless|don.t)\b/i.test(text))) {
      result = { intent:'clarify',reply:'Are you accepting the current offer?' };
    }
    const reply = ['talk','clarify'].includes(result.intent) ? result.reply : jobs.respond(mob,result,this.aimed);
    if (reply) this.say(reply);
    this.update();
  }
  updateSuggestions(mob,jobs) {
    const { offer,job,recovery } = jobs.state(mob);
    let suggestions;
    if (this.request) suggestions = [];
    else if (offer) {
      if (offer.intent === 'trade' && !offer.payment) {
        const available = carriedSummary(jobs.controller.inventory).find(stack => stack.id !== offer.id);
        suggestions = available ? [`I can give you 1 ${ITEMS.get(available.id).name}.`,'No thanks'] : ['No thanks'];
      } else {
        suggestions = ['Deal','No thanks'];
        if (offer.intent === 'trade' && offer.payment?.count > 1) {
          suggestions.push(`How about ${offer.payment.count - 1} ${ITEMS.get(offer.payment.id).name}?`);
        } else if (offer.quantity > 1) suggestions.push('How about half?');
      }
    } else if (job?.goal === 'ready' || !job && recovery.length) {
      suggestions = ['Can I have what you gathered?','What did you get?'];
    } else if (job?.needsTool || job?.waitForPlan) {
      const block = job.target ?? job.candidates?.[job.index];
      const tool = jobs.findTool(job,block)?.stack;
      suggestions = [tool ? `You can borrow my ${ITEMS.get(tool.id)?.name ?? tool.id}.` : 'What tool do you need?',
        'How’s it going?', 'Cancel the job'];
    } else if (job) {
      suggestions = ['How’s it going?', 'Can I have the results?', 'Cancel the job'];
    } else {
      suggestions = ['Gather 8 dirt', 'Drop 1 oak log', 'Can I trade for an iron ingot?'];
    }
    const key = suggestions.join('\n');
    if (key === this.suggestionKey) return;
    this.suggestionKey = key;
    this.suggestions.hidden = !suggestions.length;
    const document = this.suggestions.ownerDocument;
    this.suggestions.replaceChildren(...suggestions.map(text => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      return button;
    }));
  }
  update() {
    const { mob,jobs } = this;
    if (!mob) return;
    if (!jobs?.available(mob)) { this.close(); return; }
    const status = this.request ? 'Waiting for a reply…' : jobs.describe(mob);
    if (this.status.textContent !== status) this.status.textContent = status;
    this.send.disabled = Boolean(this.request);
    this.updateSuggestions(mob,jobs);
  }
}

