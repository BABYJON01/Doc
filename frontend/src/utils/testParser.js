// ─────────────────────────────────────────────────────────────────────────────
//  Word / PDF / PPTX matnidan test savollarini ajratib olish
//
//  Qo'llab-quvvatlanadigan formatlar (bitta faylda aralash bo'lishi ham mumkin):
//   • "1. Savol" + "A) variant" / "A. variant" / "А.вариант" (kirill harflar ham)
//   • "#Savol" + "+to'g'ri" / "-noto'g'ri"
//   • to'g'ri variant oldida yoki oxirida "*" belgisi
//   • alohida qator: "Тўғри жавоб: C", "Answer: B", "Правильный ответ: 2,3",
//     ketma-ketlik "Тўғри жавоб: 1342" / "ACDB", moslashtirish "А-1,2; Б-3,4"
//   • hech qanday belgi bo'lmasa — an'anaga ko'ra birinchi variant (A) to'g'ri
//
//  Natija: [{ question, options, answer, type, topic }]
//  type: 'single' | 'multi' | 'sequence' | 'match'
// ─────────────────────────────────────────────────────────────────────────────

const ANSWER_RE = /^\s*(?:т[ўу]ғ?р[иі]\s*жавоб|тугри\s*жавоб|to['‘’`ʻ]?g['‘’`ʻ]?ri\s*javob|правильный\s*ответ|жавоб|javob|ответ|answer)\s*[:\-–—.]?\s*(.*)$/i;
const LETTER_RE = /^\s*([+\-*]?)\s*([A-La-l]|[АБВГДЕЖабвгдеж])\s*[.)](?![A-Za-zА-Яа-я][.\s])\s*(.*)$/;
const NUMBER_RE = /^\s*([+\-*]?)\s*(\d{1,3})\s*[.)]\s*(.*)$/;
const HASH_RE = /^\s*#\s*(.*)$/;
const PM_RE = /^\s*([+\-])\s*(.+)$/;

const HOMOGLYPH = { 'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'К': 'K', 'Н': 'H', 'М': 'M' };
const CYR_ORDER = ['А', 'Б', 'В', 'Г', 'Д', 'Е', 'Ж'];

const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};

// Variant matnidagi "*" belgisini topish va olib tashlash
const stripStar = (text) => {
    let t = text.trim();
    let marked = false;
    if (t.startsWith('*')) { marked = true; t = t.slice(1).trim(); }
    if (t.endsWith('*')) { marked = true; t = t.slice(0, -1).trim(); }
    return { text: t, marked };
};

const newBlock = (question = '') => ({ question, options: [], answerRaw: null });

const letterToIndex = (letter, options) => {
    const up = letter.toUpperCase();
    let idx = options.findIndex(o => o.label && o.label.toUpperCase() === up);
    if (idx !== -1) return idx;
    const norm = HOMOGLYPH[up] || up;
    idx = options.findIndex(o => o.label && (HOMOGLYPH[o.label.toUpperCase()] || o.label.toUpperCase()) === norm);
    if (idx !== -1) return idx;
    if (/[A-L]/.test(norm)) return norm.charCodeAt(0) - 65;
    const c = CYR_ORDER.indexOf(up);
    return c;
};

// "Тўғри жавоб: ..." qatorini tahlil qilish
const parseAnswer = (raw, options) => {
    const n = options.length;
    const s = (raw || '').trim().replace(/[.;]+$/, '').trim();
    if (!s) return null;
    const compact = s.replace(/\s+/g, '');

    // Moslashtirish: "А-1,2,4; Б-3" yoki "1в, 2а, 3г"
    if (/[A-Za-zА-Яа-я]\s*[-–:]\s*\d|\d\s*[A-Za-zА-Яа-я]/.test(s) && /[,;]/.test(s)) {
        return { kind: 'match', text: s };
    }
    // Faqat harflar: "C", "AD", "ACDB"
    if (/^[A-La-lА-Жа-ж]+$/.test(compact) || /^([A-La-lА-Жа-ж][,\s]*)+$/.test(s)) {
        const letters = compact.replace(/,/g, '').split('');
        const idx = letters.map(l => letterToIndex(l, options));
        if (idx.some(i => i < 0 || i >= n)) return { kind: 'match', text: s };
        return classifyIndices(idx, n, /,/.test(s));
    }
    // Raqamlar: "2", "2,3", "1342"
    if (/^[\d\s,;]+$/.test(s)) {
        const separated = /[,;\s]/.test(s.trim());
        const nums = separated ? s.match(/\d+/g).map(Number) : compact.split('').map(Number);
        const idx = nums.map(x => x - 1);
        if (idx.some(i => i < 0 || i >= n)) return { kind: 'match', text: s };
        return classifyIndices(idx, n, separated);
    }
    return { kind: 'match', text: s };
};

const classifyIndices = (idx, n, separated) => {
    const unique = [...new Set(idx)];
    if (idx.length === 1) return { kind: 'single', index: idx[0] };
    // Hamma variantlar bir martadan va ajratgichsiz yozilgan bo'lsa — ketma-ketlik
    if (!separated && idx.length === n && unique.length === n && n >= 3) return { kind: 'sequence', order: idx };
    return { kind: 'multi', indices: unique.sort((a, b) => a - b) };
};

const comboLabel = (indices) => indices.map(i => i + 1).join(', ');
const sequenceLabel = (order) => order.map(i => i + 1).join(' → ');

const randomCombos = (n, k, correct, want) => {
    const seen = new Set([correct]);
    const out = [];
    for (let attempt = 0; attempt < 200 && out.length < want; attempt++) {
        const size = attempt < 100 ? k : Math.max(1, Math.min(n, k + (attempt % 2 ? 1 : -1)));
        const pick = shuffle([...Array(n).keys()]).slice(0, size).sort((a, b) => a - b);
        const label = comboLabel(pick);
        if (!seen.has(label)) { seen.add(label); out.push(label); }
    }
    return out;
};

const randomSequences = (order, want) => {
    const correct = sequenceLabel(order);
    const seen = new Set([correct]);
    const out = [];
    for (let attempt = 0; attempt < 200 && out.length < want; attempt++) {
        const label = sequenceLabel(shuffle(order));
        if (!seen.has(label)) { seen.add(label); out.push(label); }
    }
    return out;
};

// Moslashtirish javobidan chalg'ituvchi variantlar yasash
//  "А-1,2,4; Б-3,5"  → har guruhga bir xil sondagi boshqa raqamlar
//  "1в, 2а, 3г, 4б"  → harflarni aralashtirish
const perturbMatch = (text, want) => {
    const seen = new Set([text]);
    const out = [];
    const letterStyle = /\d\s*[a-zа-я]/i.test(text);
    const groups = text.match(/\d+(?:\s*,\s*\d+)*/g) || [];
    const maxNum = Math.max(0, ...((text.match(/\d+/g) || []).map(Number)));
    const letters = text.match(/(?<=\d\s*)[a-zа-я]/gi) || [];
    for (let attempt = 0; attempt < 300 && out.length < want; attempt++) {
        let v = text;
        if (letterStyle && letters.length > 1) {
            const sh = shuffle(letters); let j = 0;
            v = text.replace(/(?<=\d\s*)[a-zа-я]/gi, () => sh[j++]);
        } else if (groups.length && maxNum > 1) {
            v = text.replace(/\d+(?:\s*,\s*\d+)*/g, (g) => {
                const k = g.split(',').length;
                if (k >= maxNum) return g;
                return shuffle([...Array(maxNum).keys()].map(x => x + 1)).slice(0, k).sort((x, y) => x - y).join(',');
            });
        }
        if (!seen.has(v)) { seen.add(v); out.push(v); }
    }
    return out;
};

const listOptions = (options) => options.map((o, i) => `${i + 1}) ${o.text}`).join('\n');

const finalizeBlock = (block, topic) => {
    const question = block.question.trim();
    const options = block.options.filter(o => o.text);
    if (!question || options.length < 2 || options.length > 10) return null;

    let ans = block.answerRaw != null ? parseAnswer(block.answerRaw, options) : null;
    if (!ans) {
        const marked = options.map((o, i) => (o.marked ? i : -1)).filter(i => i !== -1);
        if (marked.length === 1) ans = { kind: 'single', index: marked[0] };
        else if (marked.length > 1) ans = { kind: 'multi', indices: marked };
        else ans = { kind: 'single', index: 0, assumed: true };
    }

    if (ans.kind === 'single') {
        const correctText = options[ans.index].text;
        // "б, д" yoki "A va C" kabi boshqa variantlarga ishora qiluvchi javob bo'lsa — tartibni saqlaymiz
        const refersToLetters = options.some(o => /^[a-eа-д]\s*(?:,|и|va|ва)\s*[a-eа-д]\b/i.test(o.text) || /барча|все ответы|all of the|hammasi|юқоридаги/i.test(o.text));
        const shuffled = refersToLetters ? options.map(o => o.text) : shuffle(options.map(o => o.text));
        return { question, options: shuffled, answer: shuffled.indexOf(correctText), type: 'single', topic, assumedA: !!ans.assumed };
    }
    if (ans.kind === 'multi') {
        const correct = comboLabel(ans.indices);
        const opts = shuffle([correct, ...randomCombos(options.length, ans.indices.length, correct, 3)]);
        return { question: `${question}\n${listOptions(options)}\n(To'g'ri javoblar raqamlarini tanlang)`, options: opts, answer: opts.indexOf(correct), type: 'multi', topic };
    }
    if (ans.kind === 'sequence') {
        const correct = sequenceLabel(ans.order);
        const opts = shuffle([correct, ...randomSequences(ans.order, 3)]);
        return { question: `${question}\n${listOptions(options)}\n(To'g'ri ketma-ketlikni tanlang)`, options: opts, answer: opts.indexOf(correct), type: 'sequence', topic };
    }
    // match
    const distractors = perturbMatch(ans.text, 3);
    if (distractors.length === 0) return null;
    const opts = shuffle([ans.text, ...distractors]);
    const body = block.options.map(o => o.raw).join('\n');
    return { question: `${question}\n${body}`, options: opts, answer: opts.indexOf(ans.text), type: 'match', topic };
};

export const parseTestText = (text, topic = 'Test bazasi') => {
    const lines = (text || '').split(/\r?\n/).map(l => l.replace(/ /g, ' ').trim()).filter(Boolean);
    const answerLineCount = lines.filter(l => ANSWER_RE.test(l)).length;
    // Fayl "Тўғри жавоб" qatorlari bilan yozilganmi? Unda savol shu qator bilan tugaydi.
    const answerMode = answerLineCount >= Math.max(3, lines.length / 40);

    const tests = [];
    let skipped = 0;
    let block = null;
    let lastClosed = null; // javob qatori bo'sh blokka tushsa, oldingi savolga biriktiramiz

    const close = () => {
        if (block && (block.question || block.options.length)) {
            const t = finalizeBlock(block, topic);
            if (t) { tests.push(t); lastClosed = { block, testIndex: tests.length - 1 }; }
            else if (block.options.length || block.question.length > 3) skipped++;
        }
        block = null;
    };

    const isLabelled = (l) => !!l && (LETTER_RE.test(l) || NUMBER_RE.test(l) || HASH_RE.test(l) || ANSWER_RE.test(l));
    const nextLetterSoon = (i, notA) => {
        for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
            const m = lines[j].match(LETTER_RE);
            if (m) return notA ? !/^[AАaа]$/.test(m[2]) : true;
            if (isLabelled(lines[j])) return false;
        }
        return false;
    };

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const ansMatch = line.match(ANSWER_RE);
        if (ansMatch) {
            if (block && block.options.length >= 2) {
                block.answerRaw = ansMatch[1];
                close();
            } else if (!block && lastClosed && lastClosed.block.answerRaw == null) {
                // "Тўғри жавоб" oldingi savoldan keyin alohida turibdi — qayta hisoblaymiz
                lastClosed.block.answerRaw = ansMatch[1];
                const t = finalizeBlock(lastClosed.block, topic);
                if (t) tests[lastClosed.testIndex] = t;
            }
            continue;
        }

        const hash = line.match(HASH_RE);
        if (hash) { close(); block = newBlock(hash[1]); continue; }

        const letter = line.match(LETTER_RE);
        const number = !letter && line.match(NUMBER_RE);
        const pm = !letter && !number && line.match(PM_RE);
        const plain = !letter && !number && !pm;

        if (!block) {
            block = newBlock((number ? number[3] : line).replace(/^\*+|\*+$/g, '').trim());
            continue;
        }

        const lastOpt = block.options[block.options.length - 1];

        // Savol matni bir necha qatorga bo'lingan (keyin harfli variantlar keladi)
        if (block.options.length === 0 && plain && nextLetterSoon(i, false)) {
            block.question += ' ' + line;
            continue;
        }
        // Harfli variant matni keyingi qatorga o'tib ketgan
        if (lastOpt && lastOpt.kind === 'letter' && plain && (answerMode || nextLetterSoon(i, true))) {
            lastOpt.text = (lastOpt.text + ' ' + stripStar(line).text).trim();
            if (stripStar(line).marked) lastOpt.marked = true;
            lastOpt.raw += ' ' + line;
            continue;
        }

        // "1) … 8)" bandlaridan keyin "а) правильно 1, 2, 5" tanlovlari — bandlar savol matniga o'tadi
        if (letter && /^[AАaа]$/.test(letter[2]) && lastOpt && lastOpt.kind === 'number' && block.options.every(o => o.kind === 'number')) {
            block.question += '\n' + block.options.map(o => o.raw).join('\n');
            block.options = [];
        }

        // Yangi savol boshlanishini aniqlash
        if (block.options.length >= 2) {
            let isNew = false;
            if (letter) {
                const l = letter[2].toUpperCase();
                if ((l === 'A' || l === 'А') && lastOpt.label) isNew = !answerMode;
            } else if (number) {
                if (!answerMode && (lastOpt.kind === 'letter' || Number(number[2]) !== block.options.length + 1)) isNew = true;
            } else if (plain && !answerMode && lastOpt.kind === 'letter') {
                isNew = true; // harfli variantlardan keyin oddiy qator — yangi savol
            }
            if (isNew) {
                close();
                block = newBlock((number ? number[3] : line).replace(/^\*+|\*+$/g, '').trim());
                continue;
            }
        }

        // Variant sifatida qo'shish
        let label = null, body = line, kind = 'plain', pmMarked = false;
        if (letter) { label = letter[2]; body = (letter[1] || '') + letter[3]; kind = 'letter'; }
        else if (number) { label = number[2]; body = (number[1] || '') + number[3]; kind = 'number'; }
        else if (pm) { body = pm[2]; pmMarked = pm[1] === '+'; kind = 'pm'; }
        const prefixStar = /^[+*]/.test(body) && kind !== 'pm';
        if (prefixStar) body = body.replace(/^[+*]\s*/, '');
        const { text, marked } = stripStar(body);
        block.options.push({ label, kind, text, marked: marked || pmMarked || prefixStar, raw: line });
    }
    close();

    // Faylda ko'pchilik savollarning javobi aniq belgilangan bo'lsa, belgisiz qolganlari
    // odatda buzilgan bloklar bo'ladi — ularni chiqarib tashlaymiz (aks holda A to'g'ri deb olinardi).
    let result = tests.filter(t => t.options.length <= 8);
    skipped += tests.length - result.length;
    const assumed = result.filter(t => t.assumedA).length;
    if (result.length > 0 && assumed / result.length < 0.3) {
        skipped += assumed;
        result = result.filter(t => !t.assumedA);
    }
    return { tests: result, skipped, assumedA: result.filter(t => t.assumedA).length };
};

// Eski API bilan moslik: faqat testlar massivi
export const parseDocumentTests = (text, topic) => parseTestText(text, topic).tests;
