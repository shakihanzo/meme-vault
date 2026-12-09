// 標籤輸入元件：輸入後按 Enter 或空白就變成一個標籤；點 × 刪除
// 逗號、分號等標點一律當成標籤內容的一般文字，不當分隔字元
import { el } from './util.js';

const SEP = /\s+/; // 半形、全形空白與換行
const key = (t) => t.normalize('NFKC').toLowerCase();

export class TagInput {
  constructor(container, datalistId) {
    this.tags = [];
    this.chips = el('span', { class: 'chips' });
    this.input = el('input', {
      type: 'text',
      list: datalistId,
      placeholder: '輸入標籤後按 Enter 或空白',
      enterkeyhint: 'done',
      autocomplete: 'off',
      autocapitalize: 'off',
    });
    this.root = el('div', { class: 'tag-input' }, this.chips, this.input);
    container.append(this.root);

    this.root.addEventListener('click', (e) => {
      const x = e.target.closest('[data-remove]');
      if (x) this.remove(Number(x.dataset.remove));
      else if (e.target === this.root) this.input.focus();
    });
    // Android 鍵盤的 keydown 常拿不到實際按鍵，所以用 input 事件偵測空白
    // 輸入法組字中（還在選字）不切，等組字結束再處理
    const split = () => {
      const v = this.input.value;
      if (!SEP.test(v)) return;
      const parts = v.split(SEP);
      const last = parts.pop();
      parts.forEach((p) => this.add(p));
      this.input.value = last;
    };
    this.input.addEventListener('input', (e) => {
      if (!e.isComposing) split();
    });
    this.input.addEventListener('compositionend', split);
    this.input.addEventListener('keydown', (e) => {
      // 輸入法用 Enter 確認選字時不當成「標籤完成」
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        this.commit();
      } else if (e.key === 'Backspace' && !this.input.value && this.tags.length) {
        this.remove(this.tags.length - 1);
      }
    });
    this.input.addEventListener('blur', () => this.commit());
  }

  commit() {
    if (this.input.value.trim()) this.add(this.input.value);
    this.input.value = '';
  }

  add(raw) {
    const t = raw.trim().replace(/^#+/, '');
    if (!t || this.tags.some((x) => key(x) === key(t))) return;
    this.tags.push(t);
    this.render();
  }

  remove(i) {
    this.tags.splice(i, 1);
    this.render();
  }

  setTags(tags) {
    this.tags = [...tags];
    this.input.value = '';
    this.render();
  }

  getTags() {
    this.commit();
    return [...this.tags];
  }

  setDisabled(disabled) {
    this.input.disabled = disabled;
    this.root.classList.toggle('disabled', disabled);
    for (const b of this.chips.querySelectorAll('button')) b.disabled = disabled;
  }

  render() {
    this.chips.replaceChildren(
      ...this.tags.map((t, i) =>
        el('span', { class: 'chip' }, t,
          el('button', { type: 'button', class: 'x', 'aria-label': `移除 ${t}`, dataset: { remove: String(i) } }, '×'))
      )
    );
  }
}
