'use strict';

/**
 * Толерантный парсер табличных данных Lua из Path of Building 2.
 *
 * Поддерживает:
 *  - таблицы { ... } с ключами ["x"] = v, x = v, [expr] = v и позиционными значениями;
 *  - строки, числа, true/false/nil, комментарии -- и --[[ ]];
 *  - `return <таблица>` и `return function(param, ...) ... end`, внутри которого
 *    собираются присваивания `param["key"] = таблица` (так устроены файлы баз, умений и т. п.);
 *  - `local x = значение` на верхнем уровне (значение сохраняется в результирующем объекте).
 *
 * Неизвестные выражения (вызовы функций вроде mod(...), обращения к enum-константам
 * SkillType.Spell, арифметика) не приводят к ошибке: они превращаются в null либо
 * разбираются до ближайшего разделителя. Для извлечения табличных данных этого достаточно.
 */

class LuaParseError extends Error {
  constructor(message, pos) {
    super(`${message} (позиция ${pos})`);
    this.name = 'LuaParseError';
    this.pos = pos;
  }
}

const KEYWORDS = new Set(['true', 'false', 'nil', 'return', 'function', 'end', 'local', 'if', 'then', 'else', 'elseif', 'for', 'in', 'do', 'while', 'and', 'or', 'not', 'repeat', 'until', 'break']);

function tokenize(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;
  let line = 1;
  while (i < n) {
    const ch = src[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\uFEFF') {
      i++;
      continue;
    }
    if (ch === '-' && src[i + 1] === '-') {
      // комментарий
      if (src[i + 2] === '[') {
        const eq = /^\[(=*)\[/.exec(src.slice(i + 2, i + 12));
        if (eq) {
          const close = `]${eq[1]}]`;
          const end = src.indexOf(close, i + 4 + eq[1].length);
          if (end < 0) throw new LuaParseError('Незакрытый блочный комментарий', i);
          for (let k = i; k < end; k++) if (src[k] === '\n') line++;
          i = end + close.length;
          continue;
        }
      }
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '[' && (src[i + 1] === '[' || src[i + 1] === '=')) {
      const eq = /^\[(=*)\[/.exec(src.slice(i, i + 10));
      if (eq) {
        const close = `]${eq[1]}]`;
        const start = i + eq[0].length;
        const end = src.indexOf(close, start);
        if (end < 0) throw new LuaParseError('Незакрытая длинная строка', i);
        let text = src.slice(start, end);
        if (text.startsWith('\r\n')) text = text.slice(2);
        else if (text.startsWith('\n')) text = text.slice(1);
        for (let k = start; k < end; k++) if (src[k] === '\n') line++;
        tokens.push({ type: 'string', value: text, pos: i, line });
        i = end + close.length;
        continue;
      }
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let out = '';
      while (j < n && src[j] !== quote) {
        let c = src[j];
        if (c === '\\') {
          const next = src[j + 1];
          j += 2;
          if (next === 'n') out += '\n';
          else if (next === 't') out += '\t';
          else if (next === 'r') out += '\r';
          else if (next === '\\') out += '\\';
          else if (next === '"') out += '"';
          else if (next === "'") out += "'";
          else if (next === '\n') {
            out += '\n';
            line++;
            j--;
            j++;
          } else if (next === 'x') {
            const hex = src.slice(j, j + 2);
            out += String.fromCharCode(parseInt(hex, 16) || 0);
            j += 2;
          } else if (next >= '0' && next <= '9') {
            let digits = next;
            while (j < n && digits.length < 3 && src[j] >= '0' && src[j] <= '9') digits += src[j++];
            out += String.fromCharCode(parseInt(digits, 10));
          } else if (next === 'z') {
            while (j < n && /\s/.test(src[j])) {
              if (src[j] === '\n') line++;
              j++;
            }
          } else if (next === 'u') {
            const m = /^\{([0-9a-fA-F]+)\}/.exec(src.slice(j));
            if (m) {
              out += String.fromCodePoint(parseInt(m[1], 16));
              j += m[0].length;
            }
          } else if (next != null) out += next;
          continue;
        }
        if (c === '\n') line++;
        out += c;
        j++;
      }
      if (j >= n) throw new LuaParseError('Незакрытая строка', i);
      tokens.push({ type: 'string', value: out, pos: i, line });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/.exec(src.slice(i, i + 64));
      if (m) {
        const raw = m[0];
        const value = /^0[xX]/.test(raw) ? parseInt(raw, 16) : Number(raw);
        tokens.push({ type: 'number', value, pos: i, line });
        i += raw.length;
        continue;
      }
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const word = src.slice(i, j);
      tokens.push({ type: KEYWORDS.has(word) ? 'keyword' : 'name', value: word, pos: i, line });
      i = j;
      continue;
    }
    if ('{}[]=,;().-+*/%<>#:&|~^'.includes(ch)) {
      // составные операторы
      const two = src.slice(i, i + 2);
      if (two === '==' || two === '~=' || two === '<=' || two === '>=' || two === '..') {
        tokens.push({ type: 'punct', value: two, pos: i, line });
        i += 2;
        continue;
      }
      tokens.push({ type: 'punct', value: ch, pos: i, line });
      i++;
      continue;
    }
    throw new LuaParseError(`Неожиданный символ ${JSON.stringify(ch)}`, i);
  }
  tokens.push({ type: 'eof', value: null, pos: n, line });
  return tokens;
}

class Parser {
  constructor(tokens, source) {
    this.tokens = tokens;
    this.source = source;
    this.pos = 0;
    this.locals = Object.create(null);
  }

  peek(offset = 0) {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  next() {
    return this.tokens[this.pos++];
  }

  isPunct(value, offset = 0) {
    const t = this.peek(offset);
    return t.type === 'punct' && t.value === value;
  }

  isKeyword(value, offset = 0) {
    const t = this.peek(offset);
    return t.type === 'keyword' && t.value === value;
  }

  expectPunct(value) {
    const t = this.peek();
    if (t.type === 'punct' && t.value === value) {
      this.pos++;
      return t;
    }
    throw new LuaParseError(`Ожидался ${value}, получено ${t.value ?? t.type}`, t.pos);
  }

  /** Пропустить сбалансированную скобочную конструкцию, начиная с открывающей скобки. */
  skipBalanced(open, close) {
    let depth = 0;
    do {
      const t = this.next();
      if (t.type === 'eof') return;
      if (t.type === 'punct' && t.value === open) depth++;
      else if (t.type === 'punct' && t.value === close) depth--;
    } while (depth > 0);
  }

  /** Разобрать список выражений до одного из стоп-символов (запятая/закрывающая скобка и т. п.). */
  parseExprList(stops) {
    const values = [];
    for (;;) {
      if (this.peek().type === 'eof') break;
      if (stops.some((s) => this.isPunct(s) || this.isKeyword(s))) break;
      values.push(this.parseExpr(stops));
      if (this.isPunct(',') || this.isPunct(';')) {
        this.next();
        continue;
      }
      if (this.peek().type === 'eof') break;
      if (stops.some((s) => this.isPunct(s) || this.isKeyword(s))) break;
      // неожиданный токен — пропускаем до разделителя, чтобы не падать
      this.next();
    }
    return values;
  }

  /**
   * Разобрать выражение. Возвращает значение JS либо специальный объект { __unknown: true }.
   * Аргументы stops — символы/ключевые слова, на которых выражение заканчивается.
   */
  parseExpr(stops = []) {
    const t = this.peek();
    if (t.type === 'string') {
      this.next();
      return this.maybeConcat(t.value);
    }
    if (t.type === 'number') {
      this.next();
      return this.maybeArith(t.value);
    }
    if (t.type === 'punct' && t.value === '-') {
      this.next();
      const v = this.parseExpr(stops);
      if (typeof v === 'number') return -v;
      if (v && typeof v === 'object' && typeof v.__num === 'number') return { __num: -v.__num };
      return v;
    }
    if (t.type === 'punct' && t.value === '(') {
      this.next();
      const v = this.parseExpr([')']);
      if (this.isPunct(')')) this.next();
      return v;
    }
    if (t.type === 'punct' && t.value === '{') return this.parseTable();
    if (t.type === 'keyword') {
      if (t.value === 'true') {
        this.next();
        return true;
      }
      if (t.value === 'false') {
        this.next();
        return false;
      }
      if (t.value === 'nil') {
        this.next();
        return null;
      }
      if (t.value === 'function') {
        this.skipFunction();
        return { __unknown: true };
      }
      if (t.value === 'not') {
        this.next();
        this.parseExpr(stops);
        return { __unknown: true };
      }
    }
    if (t.type === 'name') {
      this.next();
      let value = t.value;
      // цепочка .field или вызов функции
      if (this.isPunct('(')) {
        this.next();
        this.parseExprList([')']);
        if (this.isPunct(')')) this.next();
        const unknown = { __unknown: true, call: value };
        return this.parsePostfixUnknown(unknown);
      }
      while (this.isPunct('.') || this.isPunct('[')) {
        if (this.isPunct('.')) {
          this.next();
          const f = this.next();
          value += `.${f.value}`;
        } else {
          this.next();
          const key = this.parseExpr([']']);
          if (this.isPunct(']')) this.next();
          value += `[${String(key)}]`;
        }
      }
      if (this.isPunct('(')) {
        this.next();
        this.parseExprList([')']);
        if (this.isPunct(')')) this.next();
        return { __unknown: true, call: value };
      }
      if (Object.prototype.hasOwnProperty.call(this.locals, value)) return this.locals[value];
      // enum-подобные константы вроде SkillType.Spell — помечаем числом-заглушкой не пытаемся угадать
      return { __ref: value };
    }
    // Неизвестная конструкция
    this.next();
    return { __unknown: true };
  }

  parsePostfixUnknown(unknown) {
    while (this.isPunct('.') || this.isPunct('[') || this.isPunct(':')) {
      if (this.isPunct('[')) {
        this.next();
        this.parseExpr([']']);
        if (this.isPunct(']')) this.next();
      } else {
        this.next();
        this.next();
      }
    }
    return unknown;
  }

  maybeConcat(value) {
    let out = value;
    while (this.isPunct('..')) {
      this.next();
      const rhs = this.parseExpr();
      out += rhs == null ? '' : String(rhs);
    }
    return out;
  }

  maybeArith(value) {
    // Простейшая арифметика над числами (нужна для констант вида 1 + 2).
    let out = value;
    while (this.isPunct('+') || this.isPunct('-') || this.isPunct('*') || this.isPunct('/')) {
      const op = this.next().value;
      const rhs = this.peek();
      if (rhs.type === 'number') {
        this.next();
        if (op === '+') out += rhs.value;
        else if (op === '-') out -= rhs.value;
        else if (op === '*') out *= rhs.value;
        else if (op === '/') out /= rhs.value;
      } else {
        this.parseExpr();
        return { __unknown: true };
      }
    }
    return out;
  }

  parseTable() {
    this.expectPunct('{');
    const arr = [];
    const obj = {};
    let arrayIndex = 0;
    const hasNamed = { value: false };
    for (;;) {
      const t = this.peek();
      if (t.type === 'eof') throw new LuaParseError('Незакрытая таблица', t.pos);
      if (t.type === 'punct' && t.value === '}') {
        this.next();
        break;
      }
      if (t.type === 'punct' && (t.value === ',' || t.value === ';')) {
        this.next();
        continue;
      }
      // [expr] = value
      if (t.type === 'punct' && t.value === '[' && !(this.peek(1).type === 'punct' && this.peek(1).value === '[')) {
        this.next();
        const keyVal = this.parseExpr([']']);
        if (!this.isPunct(']')) {
          // нестандартный ключ — пропускаем до ']' или закрытия таблицы
          while (!this.isPunct(']') && !(this.peek().type === 'punct' && this.peek().value === '}') && this.peek().type !== 'eof') this.next();
        }
        if (this.isPunct(']')) this.next();
        if (this.isPunct('=')) {
          this.next();
          const val = this.parseExpr([',', ';', '}']);
          // Ключом может быть строка, число, enum-ссылка (SkillType.Spell) или вызов функции (тогда ключ бесполезен).
          let key = null;
          if (typeof keyVal === 'string' || typeof keyVal === 'number') key = String(keyVal);
          else if (keyVal && typeof keyVal === 'object' && typeof keyVal.__ref === 'string') key = keyVal.__ref;
          else if (keyVal && typeof keyVal === 'object' && typeof keyVal.__num === 'number') key = String(keyVal.__num);
          if (key != null) {
            if (keyVal && typeof keyVal === 'object' && typeof keyVal.__ref === 'string') {
              // enum-ключи в таблицах вроде skillTypes храним как обычные именованные поля
            }
            obj[key] = val;
            hasNamed.value = true;
          } else if (keyVal && typeof keyVal === 'object' && keyVal.__unknown) {
            // [mod(...)] = value — служебная запись statMap, пропускаем
          }
        } else {
          // [expr] без '=' — позиционное значение (редкость)
          if (typeof keyVal === 'number') arr[arrayIndex++] = keyVal;
          else arr.push(keyVal);
        }
        continue;
      }
      // name = value (но не ==)
      if (t.type === 'name' && this.peek(1).type === 'punct' && this.peek(1).value === '=') {
        this.next();
        this.next();
        const val = this.parseExpr([',', ';', '}']);
        obj[t.value] = val;
        hasNamed.value = true;
        continue;
      }
      // позиционное значение
      const val = this.parseExpr([',', ';', '}']);
      if (val && typeof val === 'object' && val.__unknown && val.call && (val.call === 'mod' || val.call === 'flag')) {
        // вызовы mod() внутри statMap пропускаем
        continue;
      }
      arr[arrayIndex++] = val;
      // после выражения может не быть запятой — просто продолжаем
    }
    if (hasNamed.value) {
      // смешанная таблица: позиционные значения кладём под числовыми ключами
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] !== undefined) obj[i + 1] = arr[i];
      }
      return obj;
    }
    return arr;
  }

  skipFunction() {
    // текущий токен — keyword function
    this.next();
    if (this.isPunct('(')) this.skipBalanced('(', ')');
    // до соответствующего end, считая вложенные function/if/for/while/do
    let depth = 1;
    while (depth > 0) {
      const t = this.next();
      if (t.type === 'eof') throw new LuaParseError('Незакрытая функция', t.pos);
      if (t.type === 'keyword') {
        if (t.value === 'function' || t.value === 'if' || t.value === 'for' || t.value === 'while') depth++;
        else if (t.value === 'end') depth--;
      }
    }
  }

  /**
   * Разбор тела функции вида `return function(param, ...) param["x"] = {...} ... end`.
   * Возвращает объект { paramName: { key: value } }.
   */
  parseFunctionBody() {
    // текущий токен — keyword function
    this.next();
    const params = [];
    if (this.isPunct('(')) {
      this.next();
      while (!this.isPunct(')') && this.peek().type !== 'eof') {
        const t = this.next();
        if (t.type === 'name') params.push(t.value);
        if (this.isPunct(',')) this.next();
      }
      if (this.isPunct(')')) this.next();
    }
    const collected = {};
    for (const p of params) collected[p] = Object.create(null);
    let depth = 1;
    while (depth > 0) {
      const t = this.peek();
      if (t.type === 'eof') throw new LuaParseError('Незакрытая функция', t.pos);
      if (t.type === 'keyword') {
        if (t.value === 'function') {
          depth++;
          this.next();
          continue;
        }
        if (t.value === 'if' || t.value === 'for' || t.value === 'while' || t.value === 'do') {
          depth++;
          this.next();
          continue;
        }
        if (t.value === 'end') {
          depth--;
          this.next();
          continue;
        }
        if (t.value === 'return') {
          this.next();
          // return внутри функции: если это return <expr> — разбираем значение в никуда
          const v = this.parseExpr([';', 'end']);
          void v;
          continue;
        }
        this.next();
        continue;
      }
      if (t.type === 'name') {
        // возможно: param["key"] = value  |  param.key = value  |  local x = value
        if (t.value === 'local' || this.isKeyword('local')) {
          this.next();
          continue;
        }
        const prev = this.tokens[this.pos - 1];
        const isStatementStart = !prev || prev.type !== 'punct' || prev.value === ';' || prev.value === '}' || prev.type === 'keyword';
        if (isStatementStart) {
          const save = this.pos;
          // local name = expr
          // (local обработан выше как keyword) — здесь только присваивания
          const target = this.next();
          if (Object.prototype.hasOwnProperty.call(collected, target.value) && this.isPunct('[')) {
            this.next();
            const key = this.parseExpr([']']);
            if (this.isPunct(']')) this.next();
            if (this.isPunct('=')) {
              this.next();
              const val = this.parseExpr([';']);
              if (typeof key === 'string' || typeof key === 'number') collected[target.value][String(key)] = val;
              continue;
            }
            this.pos = save;
            continue;
          }
          if (Object.prototype.hasOwnProperty.call(collected, target.value) && this.isPunct('.')) {
            this.next();
            const key = this.next();
            if (this.isPunct('=')) {
              this.next();
              const val = this.parseExpr([';']);
              if (key.type === 'name' || key.type === 'string') collected[target.value][String(key.value)] = val;
              continue;
            }
            this.pos = save;
            continue;
          }
          this.pos = save;
        }
        this.next();
        continue;
      }
      this.next();
    }
    return { params, collected, kind: 'function' };
  }

  parseChunk() {
    const result = { returns: undefined, globals: Object.create(null) };
    let returned = false;
    while (this.peek().type !== 'eof') {
      const t = this.peek();
      if (t.type === 'keyword' && t.value === 'return') {
        this.next();
        if (this.isKeyword('function')) {
          const info = this.parseFunctionBody();
          result.returns = info;
        } else {
          result.returns = this.parseExprList([]);
          if (Array.isArray(result.returns) && result.returns.length === 1) result.returns = result.returns[0];
        }
        returned = true;
        continue;
      }
      if (t.type === 'keyword' && t.value === 'local') {
        this.next();
        if (this.peek().type === 'name' && this.peek(1).type === 'punct' && this.peek(1).value === '=') {
          const name = this.next().value;
          this.next();
          const val = this.parseExpr([';']);
          this.locals[name] = val;
          result.globals[name] = val;
          if (this.isPunct(';')) this.next();
        } else {
          // local function / несколько имён — пропускаем строку до перевода строки по позициям
          while (this.peek().type !== 'eof' && !(this.peek().line > t.line)) this.next();
        }
        continue;
      }
      if (t.type === 'name' || (t.type === 'keyword' && t.value === 'function')) {
        const name = t.type === 'name' ? t.value : 'function';
        this.next();
        if (this.isPunct('=')) {
          this.next();
          const val = this.parseExpr([';']);
          this.locals[name] = val;
          result.globals[name] = val;
          if (this.isPunct(';')) this.next();
          continue;
        }
        // имя могло быть частью вызова/поля — пропускаем строку
        while (this.peek().type !== 'eof' && this.peek().line === t.line && !this.isPunct(';')) this.next();
        continue;
      }
      this.next();
    }
    void returned;
    return result;
  }
}

/**
 * Разобрать Lua-файл табличных данных.
 * Возвращает значение `return`, а для `return function(param) param[...] = ... end` —
 * объект { [paramName]: собранная таблица }.
 */
function parseLuaModule(source) {
  const text = String(source).replace(/^\uFEFF/, '');
  const tokens = tokenize(text);
  const parser = new Parser(tokens, text);
  const chunk = parser.parseChunk();
  const ret = chunk.returns;
  if (ret && typeof ret === 'object' && ret.kind === 'function') {
    const out = {};
    for (const p of ret.params) out[p] = Object.assign({}, ret.collected[p]);
    return out;
  }
  return ret;
}

module.exports = { parseLuaModule, tokenize, LuaParseError };
