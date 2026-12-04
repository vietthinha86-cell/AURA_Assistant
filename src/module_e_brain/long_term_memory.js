/**
 * ============================================================================
 * MODULE E: BỘ NHỚ DÀI HẠN NGƯỜI DÙNG (LONG-TERM MEMORY STORE)
 * - Lưu cục bộ tại logs/long_term_memory.json (đã nằm trong .gitignore, không đẩy lên Git)
 * - Lưu các thông tin bền vững qua mọi phiên: tên, cách xưng hô, dự án hay làm, thói quen, ghi chú
 * - Tự sinh khối tóm tắt gọn nhẹ để chèn vào system prompt của mọi bộ não AI
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');

const ALLOWED_CATEGORIES = new Set(['profile', 'project', 'habit', 'note']);
const MAX_MEMORY_ITEMS = 40;

class LongTermMemoryStore {
  constructor(projectRoot, writeLogFn) {
    this.projectRoot = path.resolve(projectRoot || process.cwd());
    this.writeLog = writeLogFn || (() => {});
    this.filePath = path.join(this.projectRoot, 'logs', 'long_term_memory.json');
    this.facts = [];
    this.reload();
  }

  _normalizeKey(rawKey) {
    return String(rawKey || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_')
      .slice(0, 60);
  }

  _normalizeCategory(rawCat) {
    const c = String(rawCat || 'note').trim().toLowerCase();
    return ALLOWED_CATEGORIES.has(c) ? c : 'note';
  }

  reload() {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.facts = [];
        return this.facts;
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed?.facts) ? parsed.facts : (Array.isArray(parsed) ? parsed : []);
      this.facts = list
        .filter((f) => f && typeof f.key === 'string' && typeof f.value === 'string' && f.key.trim() && f.value.trim())
        .map((f) => ({
          key: this._normalizeKey(f.key),
          category: this._normalizeCategory(f.category),
          value: String(f.value).trim().slice(0, 240),
          updatedAt: f.updatedAt || new Date().toISOString()
        }))
        .slice(-MAX_MEMORY_ITEMS);
    } catch (err) {
      this.writeLog('LONG_MEMORY_WARN', `Không đọc được long_term_memory.json: ${err.message}`);
      this.facts = [];
    }
    return this.facts;
  }

  _persist() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        this.filePath,
        JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), facts: this.facts }, null, 2),
        'utf8'
      );
    } catch (err) {
      this.writeLog('LONG_MEMORY_ERR', `Không lưu được long_term_memory.json: ${err.message}`);
    }
  }

  list() {
    return this.facts.slice();
  }

  remember({ category = 'note', key, value }) {
    const cleanVal = String(value || '').trim().slice(0, 240);
    const cleanKey = this._normalizeKey(key || cleanVal.slice(0, 24));
    const cleanCat = this._normalizeCategory(category);
    if (!cleanKey || !cleanVal) {
      return { success: false, error: 'Thiếu key hoặc nội dung cần ghi nhớ.' };
    }

    const now = new Date().toISOString();
    const existingIdx = this.facts.findIndex((f) => f.key === cleanKey);
    const entry = { key: cleanKey, category: cleanCat, value: cleanVal, updatedAt: now };

    if (existingIdx >= 0) {
      this.facts[existingIdx] = entry;
    } else {
      this.facts.push(entry);
      if (this.facts.length > MAX_MEMORY_ITEMS) {
        this.facts = this.facts.slice(this.facts.length - MAX_MEMORY_ITEMS);
      }
    }

    this._persist();
    this.writeLog('LONG_MEMORY_SAVE', `[${cleanCat}] ${cleanKey}="${cleanVal}" (total=${this.facts.length})`);
    return {
      success: true,
      fact: entry,
      total: this.facts.length,
      facts: this.list()
    };
  }

  forget(keyOrQuery) {
    const q = String(keyOrQuery || '').trim().toLowerCase();
    if (!q) {
      return { success: false, error: 'Thiếu từ khoá mục cần xoá.' };
    }
    const normQ = this._normalizeKey(q);
    const before = this.facts.length;
    this.facts = this.facts.filter(
      (f) => f.key !== normQ && !f.key.includes(normQ) && !f.value.toLowerCase().includes(q)
    );
    const removedCount = before - this.facts.length;
    if (removedCount > 0) {
      this._persist();
      this.writeLog('LONG_MEMORY_FORGET', `Removed ${removedCount} fact(s) matching "${q}" (remaining=${this.facts.length})`);
    }
    return {
      success: removedCount > 0,
      removedCount,
      total: this.facts.length,
      facts: this.list()
    };
  }

  clearAll() {
    const prev = this.facts.length;
    this.facts = [];
    this._persist();
    this.writeLog('LONG_MEMORY_CLEAR', `Cleared all ${prev} long-term facts.`);
    return { success: true, removedCount: prev, total: 0, facts: [] };
  }

  /**
   * Tạo khối văn bản cực gọn (~40-160 tokens) chèn vào system prompt cho mọi AI
   */
  buildPromptBlock(maxChars = 850) {
    if (!this.facts.length) return '';
    const lines = ['USER LONG-TERM MEMORY (persistently remembered across sessions - recall naturally):'];
    let len = lines[0].length;
    for (const f of this.facts) {
      const line = `- [${f.category}] ${f.key}: ${f.value}`;
      if (len + line.length + 1 > maxChars) break;
      lines.push(line);
      len += line.length + 1;
    }
    return lines.join('\n');
  }
}

module.exports = { LongTermMemoryStore, ALLOWED_CATEGORIES };
