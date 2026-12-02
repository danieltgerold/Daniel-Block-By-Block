import { carriedSummary, explicitlyGiftsTool, validReply } from './companion-dialogue.js';
import { companionSituation } from './companion-reference.js';
import { ITEMS } from './inventory.js';

const poses = [1,2,3,2];

async function requestDialogue(data, request, valid) {
  const timeout = AbortSignal.timeout(11_000);
  let response, result;
  try {
    response = await fetch('/api/companion',{method:'POST',signal:AbortSignal.any([request.signal,timeout]),
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    if (response.headers.get('Content-Type')?.includes('application/json')) result = await response.json();
  } catch {
    throw new Error(timeout.aborted ? 'Companion chat timed out. Try again.' : 'Could not connect to companion chat. Check your connection and try again.');
  }
  if (!response.ok || !valid(result)) {
    throw new Error(result?.error || 'The companion server did not return a valid reply. Try again.');
  }
  return result;
}

export function executeCompanionAction(jobs, mob, action, text, aimed) {
  if (action.intent === 'accept' && /\b(?:but|unless|if|instead|don['’]t)\b|^\s*(?:no|wait)\b/i.test(text)) {
    return 'The player changed or qualified the offer. No agreement was accepted. Ask which terms they want.';
  }
  if (action.toolTerms === 'gift' && !explicitlyGiftsTool(text)) {
    if (action.intent !== 'lend') return 'The player has not explicitly given the tool away. Ask if the tool should be returned.';
    action = {...action,toolTerms:'loan'};
  }
  if (action.intent === 'gift' && !explicitlyGiftsTool(text)) {
    return 'No items were transferred. Ask whether the player is offering a gift or payment.';
  }
  if (action.intent !== 'status' && /^(?:how|why|what|where) (?:do|does|can|would|should) (?:i|players?)\b/i.test(text)) {
    return 'No job action was taken. The player asked for advice. Ask them to clarify what they want to know.';
  }
  return jobs.respond(mob,action,aimed);
}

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
    if (this.pendingResult) this.remember('game',this.pendingResult);
    this.pendingResult = null;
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
    speaker.textContent = (role === 'user' ? 'You' : role === 'game' ? 'Game' : role === 'error' ? 'Connection error' : this.title.textContent) + ' ';
    if (role === 'error') row.setAttribute('role','alert');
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
    const history = this.history.filter(row => row.role !== 'error').slice(-8).map(row =>
      row.role === 'game' ? {role:'assistant',content:'Game result: '+row.content} : row);
    const state = jobs.state(mob), revision = state.revision;
    const context = () => ({ ...jobs.context(mob), aimed:this.aimed?.id ?? null,anger:jobs.anger(mob) });
    const inventory = () => carriedSummary(jobs.controller.inventory);
    this.field.value = '';
    this.remember('user',text);
    this.addRow('user',text);
    const request = this.request = new AbortController();
    const current = () => this.request === request && this.mob === mob && this.jobs === jobs && jobs.available(mob);
    const turn = {npc:mob.definition.id,message:text,history};
    this.update();
    try {
      const action = await requestDialogue({...turn,inventory:inventory(),context:context(),
        situation:companionSituation(jobs.controller,mob)},request,validReply);
      if (!current()) return;
      if (['talk','clarify'].includes(action.intent)) {
        this.say(action.reply);
        return;
      }
      const outcome = state.revision !== revision && action.intent !== 'status'
        ? 'The job or offer changed while the player was speaking. No action was taken. Ask the player to check the current terms and try again.'
        : executeCompanionAction(jobs,mob,action,text,this.aimed);
      if (!outcome) return;
      this.pendingResult = outcome;
      const narration = await requestDialogue({...turn,phase:'narrate',outcome,context:context(),inventory:inventory()},
        request,row => typeof row?.reply === 'string' && row.reply.trim() && row.reply.length <= 650);
      if (current()) {
        this.pendingResult = null;
        this.say(narration.reply);
      }
    } catch (error) {
      if (!current()) return;
      if (this.pendingResult) {
        this.remember('game',this.pendingResult);
        this.addRow('game',this.pendingResult);
        this.pendingResult = null;
      }
      const message = error.message;
      this.remember('error',message);
      this.addRow('error',message);
    } finally {
      if (this.request === request) {
        this.request = null;
        this.update();
      }
    }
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

